import { inject, injectable } from "tsyringe";
import type {
  MessageSource,
  SendInstagramMessageResponseDTO,
  StoredContent,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { Chat } from "@modules/conversations/domain/entity/chat.entity";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { hasReadLatest } from "@modules/conversations/domain/value-object/last-read";
import { hasWindow } from "@modules/conversations/domain/value-object/service-window";
import type { SendInstagramMessageDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { InstagramOutgoing } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type {
  IInstagramOutboxRepository,
  InstagramOutboxMessage,
} from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import { INSTAGRAM_OUTBOX_QUEUE } from "@modules/instagram/domain/value-object/instagram-queues";
import { instagramMediaKey } from "@modules/instagram/domain/value-object/instagram-media";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";

const HOUR_MS = 60 * 60 * 1000;
/** The key is part of a database index, which limits its size. */
const MAX_IDEMPOTENCY_KEY_LENGTH = 200;

export interface SendInstagramMessageInput extends SendInstagramMessageDTO {
  accountId: string;
  deviceId: string;
  idempotencyKey: string;
  source: MessageSource;
  /** Who sends it from the dashboard. */
  userId?: string | undefined;
  /** Limits of the API token: chat ids. Empty or absent means anyone. */
  allowedRecipients?: string[] | undefined;
  /** Whether the API token may send a file from a URL. The dashboard always
   *  may. */
  allowMediaUrls?: boolean | undefined;
  /** The newest message of the chat that the caller read. A newer one refuses
   *  the send, because the answer did not take it into account. */
  lastMessageId?: string | undefined;
  /** Set when the image `url` is our own link to this upload (`POST /media`):
   *  no client chose it, and the message's file is copied from the upload. */
  mediaUploadId?: string | undefined;
}

/**
 * The only way to send from an Instagram device. It decides whether a message
 * may go, and saves it: from then on it is in the chat, and a worker sends it.
 * Only to somebody who wrote: Instagram has no first contact and no template.
 */
@injectable()
export class SendInstagramMessageUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.InstagramOutboxRepository)
    private readonly outbox: IInstagramOutboxRepository,
    @inject(DI_TOKENS.QueueProvider)
    private readonly queues: IQueueProvider,
    @inject(DI_TOKENS.SecretCipher)
    private readonly cipher: IContentCipher,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
  ) {}

  async execute(
    input: SendInstagramMessageInput,
  ): Promise<SendInstagramMessageResponseDTO> {
    const { accountId, deviceId, idempotencyKey, message } = input;
    await this.instagram.credentials(accountId, deviceId);
    this.assertMediaUrls(input);
    if (
      idempotencyKey.length === 0 ||
      idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH
    ) {
      throw new BadRequestError(
        `The idempotency key must have 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
      );
    }

    // Before everything that can change: a replay must succeed even if the
    // window is closed by now.
    const requestHash = this.hash(input);
    const previous = await this.outbox.findByIdempotencyKey(
      deviceId,
      idempotencyKey,
    );
    const chat = await this.conversations.findChatById(
      accountId,
      deviceId,
      input.chatId,
    );
    if (!chat) {
      throw new NotFoundError(
        "Chat not found",
        undefined,
        ErrorCodes.CHAT_NOT_FOUND,
      );
    }
    if (!isAllowedRecipient(input.allowedRecipients ?? [], [chat.id])) {
      throw new ForbiddenError(
        "This token may not send to this recipient",
        undefined,
        ErrorCodes.RECIPIENT_NOT_ALLOWED,
      );
    }
    if (previous) return this.replay(previous, requestHash);
    // Known only by the username of its comments: Meta has no one to send to.
    if (chat.igsid === null) {
      throw new ConflictError(
        "This chat only has comments and mentions",
        undefined,
        ErrorCodes.INSTAGRAM_PUBLIC_ONLY_CHAT,
      );
    }
    await this.assertUnchanged(input, chat);

    const now = new Date();
    const windowClosesAt = chat.windowClosesAt;
    if (!hasWindow(windowClosesAt, now)) {
      throw new ConflictError(
        "The 24-hour window is closed",
        undefined,
        ErrorCodes.WINDOW_CLOSED,
      );
    }
    const replyTo = await this.findReply(input, chat);
    const deadline = new Date(
      now.getTime() + this.config.OUTBOX_TTL_HOURS * HOUR_MS,
    );
    const { message: saved, isNew } = await this.outbox.enqueue({
      accountId,
      deviceId,
      chatId: chat.id,
      idempotencyKey,
      requestHash,
      source: input.source,
      sentByUserId: input.userId ?? null,
      outgoing: {
        ...toOutgoing(deviceId, message),
        ...(replyTo && { replyToMid: replyTo.mid }),
      },
      content: toContent(message),
      mediaUploadId:
        message.type === "image" ? (input.mediaUploadId ?? null) : null,
      replyToMessageId: replyTo?.id ?? null,
      // Never after the window: Meta would refuse it.
      expiresAt:
        windowClosesAt && windowClosesAt < deadline ? windowClosesAt : deadline,
      now,
    });
    if (!isNew) return this.replay(saved, requestHash);
    await this.queues.announce(INSTAGRAM_OUTBOX_QUEUE, {
      chatId: saved.chatId,
    });
    return toResponse(saved);
  }

  private hash({
    chatId,
    message,
    replyToMessageId,
    mediaUploadId,
  }: SendInstagramMessageInput) {
    return this.cipher.fingerprint(
      JSON.stringify(
        mediaUploadId && message.type === "image"
          ? // The same file whatever link it was given this time.
            [
              chatId,
              { type: "image", upload: mediaUploadId },
              replyToMessageId ?? null,
            ]
          : [chatId, message, replyToMessageId ?? null],
      ),
    );
  }

  private replay(
    message: InstagramOutboxMessage,
    requestHash: string,
  ): SendInstagramMessageResponseDTO {
    if (message.requestHash === requestHash) return toResponse(message);
    throw new ConflictError(
      "This Idempotency-Key was already used with a different payload",
      undefined,
      ErrorCodes.IDEMPOTENCY_KEY_CONFLICT,
    );
  }

  private async assertUnchanged(
    { accountId, deviceId, lastMessageId }: SendInstagramMessageInput,
    chat: Chat,
  ): Promise<void> {
    if (lastMessageId === undefined) return;
    const recent = await this.conversations.listMessages(accountId, deviceId, {
      chatId: chat.id,
      limit: 1,
    });
    if (hasReadLatest(recent[0], lastMessageId)) return;
    throw new ConflictError(
      "The chat has newer messages: read it again before you answer",
      undefined,
      ErrorCodes.CHAT_CHANGED,
    );
  }

  /** A URL chosen by a deceived agent would carry data out, even if it is Meta
   *  who fetches it. */
  private assertMediaUrls({
    source,
    allowMediaUrls,
    message,
    mediaUploadId,
  }: SendInstagramMessageInput): void {
    if (source === "dashboard" || allowMediaUrls || mediaUploadId) return;
    if (message.type !== "image" || message.media.url === undefined) return;
    throw new ForbiddenError(
      "This token may not send files from a URL",
      undefined,
      ErrorCodes.MEDIA_URL_NOT_ALLOWED,
    );
  }

  /** Meta's id of the message, which has to be of this chat. A file of a
   *  message is answered as the message. */
  private async findReply(
    { accountId, deviceId, replyToMessageId }: SendInstagramMessageInput,
    chat: Chat,
  ): Promise<{ id: string; mid: string } | null> {
    if (replyToMessageId === undefined) return null;
    const message = await this.conversations.findMessage(
      accountId,
      deviceId,
      replyToMessageId,
    );
    const found = message?.toJSON();
    const waMessageId = found?.waMessageId;
    // A deleted message is nothing Meta can quote.
    const canQuote = found !== undefined && found.deletedAt === null;
    if (message && waMessageId && canQuote && message.chatId === chat.id) {
      return { id: message.id, mid: waMessageId.split("#")[0]! };
    }
    throw new NotFoundError(
      "Message not found",
      undefined,
      ErrorCodes.MESSAGE_NOT_FOUND,
    );
  }
}

const toOutgoing = (
  deviceId: string,
  message: SendInstagramMessageDTO["message"],
): InstagramOutgoing => {
  if (message.type === "text") return { text: message.text };
  const { media } = message;
  return {
    image:
      media.mediaId === undefined
        ? { url: media.url }
        : { storageKey: instagramMediaKey(deviceId, media.mediaId) },
  };
};

const toContent = (
  message: SendInstagramMessageDTO["message"],
): StoredContent =>
  message.type === "text" ? { text: message.text } : { media: {} };

const toResponse = ({
  id,
  chatId,
  status,
}: InstagramOutboxMessage): SendInstagramMessageResponseDTO => ({
  messageId: id,
  chatId,
  status,
});
