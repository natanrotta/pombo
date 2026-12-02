import { inject, injectable } from "tsyringe";
import {
  INSTAGRAM_REACTION_EMOJIS,
  type MessageSource,
  type SendInstagramMessageResponseDTO,
  type StoredContent,
  type StoredMessageType,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { Chat } from "@modules/conversations/domain/entity/chat.entity";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { hasReadLatest } from "@modules/conversations/domain/value-object/last-read";
import { hasWindow } from "@modules/conversations/domain/value-object/service-window";
import type { SendInstagramMessageDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type {
  InstagramAttachmentType,
  InstagramOutgoing,
  InstagramReactionOutgoing,
} from "@modules/instagram/domain/provider/instagram-graph-api.interface";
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
  /** Set when the file's `url` is our own link to this upload (`POST /media`):
   *  no client chose it, and the message's file is copied from the upload. */
  mediaUploadId?: string | undefined;
}

type RequestMessage = SendInstagramMessageDTO["message"];
type Reaction = Extract<RequestMessage, { type: "reaction" }>;
type Message = Exclude<RequestMessage, Reaction>;

/** How Instagram shows the heart in a chat: as its emoji. */
const HEART_TEXT = "❤️";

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
    if (message.type === "reaction") assertReaction(input, message);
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
    const deadline = new Date(
      now.getTime() + this.config.OUTBOX_TTL_HOURS * HOUR_MS,
    );
    // Never after the window: Meta would refuse it.
    const expiresAt =
      windowClosesAt && windowClosesAt < deadline ? windowClosesAt : deadline;
    const { message: saved, isNew } =
      message.type === "reaction"
        ? await this.outbox.enqueueReaction({
            deviceId,
            chatId: chat.id,
            idempotencyKey,
            requestHash,
            reaction: await this.toReaction(input, message, chat),
            expiresAt,
            now,
          })
        : await this.enqueue(input, message, chat, {
            requestHash,
            expiresAt,
            now,
          });
    if (!isNew) return this.replay(saved, requestHash);
    await this.queues.announce(INSTAGRAM_OUTBOX_QUEUE, {
      chatId: saved.chatId,
    });
    return toResponse(saved);
  }

  private async enqueue(
    input: SendInstagramMessageInput,
    message: Message,
    chat: Chat,
    queue: { requestHash: string; expiresAt: Date; now: Date },
  ) {
    const replyTo = await this.findReply(input, chat);
    const { type, content } = toStored(message);
    return this.outbox.enqueue({
      accountId: input.accountId,
      deviceId: input.deviceId,
      chatId: chat.id,
      idempotencyKey: input.idempotencyKey,
      requestHash: queue.requestHash,
      source: input.source,
      sentByUserId: input.userId ?? null,
      outgoing: {
        ...toOutgoing(input.deviceId, message),
        ...(replyTo && { replyToMid: replyTo.mid }),
      },
      contentType: type,
      content,
      mediaUploadId: "media" in message ? (input.mediaUploadId ?? null) : null,
      replyToMessageId: replyTo?.id ?? null,
      expiresAt: queue.expiresAt,
      now: queue.now,
    });
  }

  /**
   * Meta's id of a message the person sent in this chat, still there. A
   * comment, a mention or our own message is nothing Meta reacts to: it
   * would be refused after it left.
   */
  private async toReaction(
    { accountId, deviceId }: SendInstagramMessageInput,
    { messageId, emoji }: Reaction,
    chat: Chat,
  ): Promise<InstagramReactionOutgoing> {
    const target = await this.conversations.findMessage(
      accountId,
      deviceId,
      messageId,
    );
    const { waMessageId, deletedAt } = target?.toJSON() ?? {};
    if (!target || target.chatId !== chat.id) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    // Comments and mentions are `comment:…`, `mention:…`: Meta's ids of direct
    // messages have no colon.
    if (
      target.fromMe ||
      deletedAt ||
      !waMessageId ||
      waMessageId.includes(":")
    ) {
      throw new BadRequestError(
        "Instagram reacts only to a direct message the person sent",
        undefined,
        ErrorCodes.MESSAGE_NOT_REACTABLE,
      );
    }
    return {
      kind: "reaction",
      // A file of a message is reacted to as the message.
      mid: waMessageId.split("#")[0]!,
      react: emoji !== "",
    };
  }

  private hash({
    chatId,
    message,
    replyToMessageId,
    mediaUploadId,
  }: SendInstagramMessageInput) {
    return this.cipher.fingerprint(
      JSON.stringify(
        mediaUploadId && "media" in message
          ? // The same file whatever link it was given this time.
            [
              chatId,
              { type: message.type, upload: mediaUploadId },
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
    if (!("media" in message) || message.media.url === undefined) return;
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
    // A deleted message is nothing Meta can quote, nor a comment, a mention
    // or a tap on a button, whose ids are Pingo's (`comment:…`).
    const canQuote =
      found !== undefined &&
      found.deletedAt === null &&
      !waMessageId?.includes(":");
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

/** Only ❤, and nothing to take it back: Instagram has no other reaction. A
 *  reaction quotes nothing. */
function assertReaction(
  { replyToMessageId }: SendInstagramMessageInput,
  { emoji }: Reaction,
): void {
  if (!(INSTAGRAM_REACTION_EMOJIS as readonly string[]).includes(emoji)) {
    throw new BadRequestError(
      'Instagram reacts only with "❤" ("" takes it back)',
      undefined,
      ErrorCodes.CHANNEL_NOT_SUPPORTED,
    );
  }
  if (replyToMessageId !== undefined) {
    throw new BadRequestError("A reaction answers no message");
  }
}

/** What Meta calls each kind of file. A GIF is an image. */
const ATTACHMENTS: Record<
  Extract<Message, { media: unknown }>["type"],
  InstagramAttachmentType
> = {
  image: "image",
  gif: "image",
  video: "video",
  audio: "audio",
  document: "file",
};

const toOutgoing = (
  deviceId: string,
  message: Message,
): Exclude<InstagramOutgoing, InstagramReactionOutgoing> => {
  switch (message.type) {
    case "text":
      return { kind: "text", text: message.text };
    case "heart":
      return { kind: "heart" };
    case "buttons":
      return {
        kind: "text",
        text: message.text,
        quickReplies: message.buttons.map(({ id, title }) => ({
          title,
          payload: id,
        })),
      };
    case "cta_url":
      return {
        kind: "links",
        text: message.text,
        buttons: [{ title: message.buttonText, url: message.url }],
      };
    default: {
      const { media } = message;
      return {
        kind: "file",
        type: ATTACHMENTS[message.type],
        source:
          "mediaId" in media && media.mediaId !== undefined
            ? { storageKey: instagramMediaKey(deviceId, media.mediaId) }
            : { url: media.url! },
      };
    }
  }
};

/** As the chat keeps it: the same content as any other channel. */
const toStored = (
  message: Message,
): { type: StoredMessageType; content: StoredContent } => {
  switch (message.type) {
    case "text":
      return { type: "text", content: { text: message.text } };
    case "heart":
      return { type: "text", content: { text: HEART_TEXT } };
    case "buttons":
      return {
        type: "interactive",
        content: {
          text: message.text,
          interactive: {
            kind: "quick_replies",
            buttons: message.buttons.map(({ id, title }) => ({ id, title })),
          },
        },
      };
    case "cta_url":
      return {
        type: "interactive",
        content: {
          text: message.text,
          interactive: {
            kind: "button_template",
            buttons: [{ title: message.buttonText, url: message.url }],
          },
        },
      };
    case "gif":
      return { type: "image", content: { media: { gif: true } } };
    case "document":
      return {
        type: "document",
        content: {
          media: message.fileName ? { fileName: message.fileName } : {},
        },
      };
    default:
      return { type: message.type, content: { media: {} } };
  }
};

const toResponse = ({
  id,
  chatId,
  status,
}: InstagramOutboxMessage): SendInstagramMessageResponseDTO => ({
  messageId: id,
  chatId,
  status,
});
