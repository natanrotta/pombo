import { inject, injectable } from "tsyringe";
import type { SentFile } from "@modules/conversations/domain/provider/channel.interface";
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
import {
  replaySend,
  type SendFailure,
  sendNow,
} from "@modules/conversations/application/service/send-now";
import { hasWindow } from "@modules/conversations/domain/value-object/service-window";
import type { SendInstagramMessageDTO } from "@modules/instagram/application/dto/instagram.dto";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type {
  IInstagramGraphApi,
  InstagramAccess,
  InstagramAttachmentType,
  InstagramOutgoing,
  InstagramReactionOutgoing,
  InstagramSendable,
} from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { InstagramCredentials } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type {
  BeginInstagramSend,
  IInstagramSendsRepository,
  InstagramSendContent,
  InstagramSentMessage,
} from "@modules/instagram/domain/repository/instagram-sends-repository.interface";
import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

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
   *  no client chose it. */
  mediaUploadId?: string | undefined;
  /** The copy of that upload that the message keeps. */
  mediaFile?: SentFile | undefined;
}

type RequestMessage = SendInstagramMessageDTO["message"];
type Reaction = Extract<RequestMessage, { type: "reaction" }>;
type Message = Exclude<RequestMessage, Reaction>;

/** How Instagram shows the heart in a chat: as its emoji. */
const HEART_TEXT = "❤️";

/** Who asks for a message to be sent again, and which one. */
export interface ResendInstagramMessageInput {
  accountId: string;
  deviceId: string;
  messageId: string;
  idempotencyKey: string;
  source: MessageSource;
  userId?: string | undefined;
  allowedRecipients?: string[] | undefined;
}

/** What leaves: a message as Meta takes it, or a reaction. */
type Ready =
  | { kind: "message"; message: InstagramSendable; replyToMid: string | null }
  | InstagramReactionOutgoing;

/** Meta has nobody to send it to. */
class NoRecipientError extends Error {}

/**
 * The only way to send from an Instagram device. It decides whether a message
 * may go, saves it (from then on it is in the chat) and asks Meta in the same
 * request: the answer says whether Meta took it. Nothing is tried twice: one
 * that failed is sent again by a person (`resend`). Only to somebody who
 * wrote: Instagram has no first contact and no template.
 */
@injectable()
export class SendInstagramMessageUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.InstagramSendsRepository)
    private readonly sends: IInstagramSendsRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.SecretCipher)
    private readonly cipher: IContentCipher,
  ) {}

  async execute(
    input: SendInstagramMessageInput,
  ): Promise<SendInstagramMessageResponseDTO> {
    const { accountId, deviceId, idempotencyKey, message } = input;
    const credentials = await this.instagram.credentials(accountId, deviceId);
    this.assertMediaUrls(input);
    if (message.type === "reaction") assertReaction(input, message);
    assertKey(idempotencyKey);

    // Before everything that can change: a replay must succeed even if the
    // window is closed by now.
    const requestHash = this.hash(input);
    const previous = await this.sends.findByIdempotencyKey(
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
    if (previous) return toResponse(replaySend(previous, requestHash));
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
    if (!hasWindow(chat.windowClosesAt, now)) {
      throw new ConflictError(
        "The 24-hour window is closed",
        undefined,
        ErrorCodes.WINDOW_CLOSED,
      );
    }
    const content =
      message.type === "reaction"
        ? await this.toReaction(input, message, chat)
        : await this.toContent(input, message, chat);
    return this.deliver(credentials, {
      ...content,
      accountId,
      deviceId,
      chatId: chat.id,
      idempotencyKey,
      requestHash,
      source: input.source,
      sentByUserId: input.userId ?? null,
      now,
    });
  }

  /**
   * Sends a message of this device again, as a new one: what it said, to the
   * same chat, under a new key. Only one that failed, and that still has what
   * it sent. The old one stays as it is.
   */
  async resend(
    input: ResendInstagramMessageInput,
  ): Promise<SendInstagramMessageResponseDTO> {
    const { accountId, deviceId, idempotencyKey, messageId } = input;
    const credentials = await this.instagram.credentials(accountId, deviceId);
    assertKey(idempotencyKey);
    const requestHash = this.cipher.fingerprint(
      JSON.stringify({ resend: messageId }),
    );
    const previous = await this.sends.findByIdempotencyKey(
      deviceId,
      idempotencyKey,
    );
    const original = await this.sends.findSent(accountId, deviceId, messageId);
    const chat =
      original &&
      (await this.conversations.findChatById(
        accountId,
        deviceId,
        original.chatId,
      ));
    if (!original || !chat) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    if (!isAllowedRecipient(input.allowedRecipients ?? [], [chat.id])) {
      throw new ForbiddenError(
        "This token may not send to this recipient",
        undefined,
        ErrorCodes.RECIPIENT_NOT_ALLOWED,
      );
    }
    if (previous) return toResponse(replaySend(previous, requestHash));
    const { id: _id, chatId, status, ...sent } = original;
    const { outgoing } = sent;
    if (status !== "FAILED" || outgoing === null) {
      throw new ConflictError(
        "Only a message that failed can be sent again",
        undefined,
        ErrorCodes.MESSAGE_NOT_RESENDABLE,
      );
    }
    const now = new Date();
    if (!hasWindow(chat.windowClosesAt, now)) {
      throw new ConflictError(
        "The 24-hour window is closed",
        undefined,
        ErrorCodes.WINDOW_CLOSED,
      );
    }
    return this.deliver(credentials, {
      ...sent,
      outgoing,
      accountId,
      deviceId,
      chatId,
      idempotencyKey,
      requestHash,
      source: input.source,
      sentByUserId: input.userId ?? null,
      now,
    });
  }

  /** Saves it, asks Meta, and saves what Meta said. */
  private async deliver(
    credentials: InstagramCredentials,
    data: BeginInstagramSend,
  ): Promise<SendInstagramMessageResponseDTO> {
    const { message, isNew, to } = await this.sends.begin(data);
    if (!isNew) return toResponse(replaySend(message, data.requestHash));
    const send = {
      id: message.id,
      deviceId: data.deviceId,
      outgoing: data.outgoing,
    };
    await sendNow(message, {
      call: () => {
        if (to === null) throw new NoRecipientError();
        const content = readyOf(data.outgoing);
        return this.instagram.call(credentials, (access) =>
          this.send(access, to, content),
        );
      },
      complete: (mid) => this.sends.complete(send, mid),
      fail: (failure) => this.sends.fail(send, failure, data.now),
      failureOf,
    });
    const sent = await this.sends.findById(data.accountId, message.id);
    return toResponse(sent ?? message);
  }

  /** Meta's id of the message; null for a reaction, which has none. */
  private async send(
    access: InstagramAccess,
    to: string,
    content: Ready,
  ): Promise<string | null> {
    if (content.kind === "reaction") {
      await this.graph.react(access, to, content.mid, content.react);
      return null;
    }
    return this.graph.send(access, to, content.message, content.replyToMid);
  }

  private async toContent(
    input: SendInstagramMessageInput,
    message: Message,
    chat: Chat,
  ): Promise<InstagramSendContent> {
    const replyTo = await this.findReply(input, chat);
    const { type, content } = toStored(message);
    return {
      outgoing: {
        ...toOutgoing(message),
        ...(replyTo && { replyToMid: replyTo.mid }),
      },
      contentType: type,
      // Read back like the other channels' quotes.
      content: replyTo
        ? { ...content, quotedWaMessageId: replyTo.mid }
        : content,
      media: "media" in message ? (input.mediaFile ?? null) : null,
      replyToMessageId: replyTo?.id ?? null,
    };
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
  ): Promise<InstagramSendContent> {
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
      outgoing: {
        kind: "reaction",
        // A file of a message is reacted to as the message.
        mid: waMessageId.split("#")[0]!,
        react: emoji !== "",
      },
      // Its row is never shown: the reaction is on the target, once Meta
      // takes it.
      contentType: "reaction",
      content: {},
      media: null,
      replyToMessageId: null,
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
    if (!("media" in message)) return;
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
      return {
        kind: "file",
        type: ATTACHMENTS[message.type],
        source: { url: message.media.url },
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

function assertKey(idempotencyKey: string): void {
  if (
    idempotencyKey.length > 0 &&
    idempotencyKey.length <= MAX_IDEMPOTENCY_KEY_LENGTH
  ) {
    return;
  }
  throw new BadRequestError(
    `The idempotency key must have 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
  );
}

/** What was saved, as Meta takes it. */
function readyOf(outgoing: InstagramOutgoing): Ready {
  if (outgoing.kind === "reaction") return outgoing;
  const { replyToMid = null, ...rest } = outgoing;
  if (rest.kind !== "file") {
    return { kind: "message", message: rest, replyToMid };
  }
  return {
    kind: "message",
    message: { kind: "file", type: rest.type, url: rest.source.url },
    replyToMid,
  };
}

/** What Meta's answer, or its silence, says. Meta has no idempotency key: a
 *  request that may have arrived is not sent again either. */
function failureOf(error: unknown): SendFailure | null {
  if (error instanceof InstagramApiError) {
    return {
      code: error.metaCode,
      reason: error.reason,
      details: error.metaDetails,
      refused: true,
    };
  }
  if (error instanceof InstagramUnreachableError) {
    return {
      code: null,
      reason: "meta_unavailable",
      details: null,
      refused: false,
    };
  }
  if (error instanceof NoRecipientError) {
    return { code: null, reason: "unreadable", details: null, refused: true };
  }
  return null;
}

const toResponse = ({
  id,
  chatId,
  status,
}: Pick<
  InstagramSentMessage,
  "id" | "chatId" | "status"
>): SendInstagramMessageResponseDTO => ({
  messageId: id,
  chatId,
  status,
});
