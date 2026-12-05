import { inject, injectable } from "tsyringe";
import type { SentFile } from "@modules/conversations/domain/provider/channel.interface";
import type {
  MessageSource,
  OfficialMediaSource,
  OfficialMessageContent,
  SendOfficialMessageResponseDTO,
  StoredContent,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { Chat } from "@modules/conversations/domain/entity/chat.entity";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { hasReadLatest } from "@modules/conversations/domain/value-object/last-read";
import type { SendOfficialMessageDTO } from "@modules/whatsapp-official/application/dto/official-message.dto";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type {
  IMetaCloudApi,
  MetaRecipient,
} from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type {
  OfficialCredentials,
  OfficialTarget,
} from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { OfficialIdentity } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type {
  BeginOfficialSend,
  IOfficialSendsRepository,
  OfficialMessage,
  OfficialSendContent,
} from "@modules/whatsapp-official/domain/repository/official-sends-repository.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import {
  metaMediaIdOf,
  type OfficialOutgoing,
  toOutgoing,
  toReactionOutgoing,
  toStoredContent,
} from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import {
  isComplete,
  toTemplateContent,
  toTemplateOutgoing,
} from "@modules/whatsapp-official/domain/value-object/template-definition";
import {
  replaySend,
  type SendFailure,
  sendNow,
} from "@modules/conversations/application/service/send-now";
import { hasWindow } from "@modules/conversations/domain/value-object/service-window";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  GoneError,
  NotFoundError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

const HOUR_MS = 60 * 60 * 1000;
/** Meta delivers no reaction to an older message. */
const REACTION_DAYS = 30;
/** The key is part of a database index, which limits its size. */
const MAX_IDEMPOTENCY_KEY_LENGTH = 200;

export interface SendOfficialMessageInput extends SendOfficialMessageDTO {
  accountId: string;
  deviceId: string;
  idempotencyKey: string;
  source: MessageSource;
  /** Who sends it from the dashboard. */
  userId?: string | undefined;
  /** Limits of the API token: phones (digits) or chat ids. Empty or absent means
   *  anyone. */
  allowedRecipients?: string[] | undefined;
  /** Whether the API token may send a file from a URL. The dashboard always
   *  may. */
  allowMediaUrls?: boolean | undefined;
  /** The newest message of the chat that the caller read. A newer one refuses
   *  the send, because the answer did not take it into account. */
  lastMessageId?: string | undefined;
  /** Set when the media `url` is our own link to this upload (`POST /media`):
   *  no client chose it. */
  mediaUploadId?: string | undefined;
  /** The copy of that upload that the message keeps. */
  mediaFile?: SentFile | undefined;
}

type RequestMessage = SendOfficialMessageDTO["message"];

interface Prepared {
  outgoing: OfficialOutgoing;
  content: StoredContent;
  templateId: string | null;
}

/** Who asks for a message to be sent again, and which one. */
export interface ResendOfficialMessageInput {
  accountId: string;
  deviceId: string;
  messageId: string;
  idempotencyKey: string;
  source: MessageSource;
  userId?: string | undefined;
  allowedRecipients?: string[] | undefined;
}

/** There is nobody to send it to. */
class NoRecipientError extends Error {}

/**
 * The only way to send from an official device. It decides whether a message
 * may go, saves it (from then on it is in the chat) and asks Meta in the same
 * request: the answer says whether Meta took it. Nothing is tried twice: one
 * that failed is sent again by a person (`resend`). It has nothing in common
 * with the sends of the unofficial devices.
 */
@injectable()
export class SendOfficialMessageUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.OfficialSendsRepository)
    private readonly sends: IOfficialSendsRepository,
    @inject(DI_TOKENS.MessageTemplatesRepository)
    private readonly templates: IMessageTemplatesRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.SecretCipher)
    private readonly cipher: IContentCipher,
  ) {}

  async execute(
    input: SendOfficialMessageInput,
  ): Promise<SendOfficialMessageResponseDTO> {
    const { accountId, deviceId, idempotencyKey, message } = input;
    const credentials = await this.official.credentials(accountId, deviceId);
    const { officialAccountId } = credentials;
    this.assertMediaUrls(input);
    assertKey(idempotencyKey);

    // Before everything that can change: a replay must succeed even if the
    // window is closed by now, or the template is gone.
    const requestHash = this.hash(input);
    const previous = await this.sends.findByIdempotencyKey(
      deviceId,
      idempotencyKey,
    );
    const chat = await this.findChat(input);
    this.assertAllowed(input, chat);
    if (previous) return toResponse(replaySend(previous, requestHash));
    await this.assertUnchanged(input, chat);

    const now = new Date();
    this.assertOwnMedia(input);
    const windowClosesAt = chat?.windowClosesAt ?? null;
    const isTemplate = message.type === "template";
    // Every kind but a template, reactions included: nothing leaves outside.
    // Meta does not say whether a reaction needs the window; this assumes so.
    if (!isTemplate && !hasWindow(windowClosesAt, now)) {
      throw new ConflictError(
        "The 24-hour window is closed",
        undefined,
        ErrorCodes.WINDOW_CLOSED,
      );
    }
    if (message.type === "reaction" && input.replyToMessageId) {
      throw new BadRequestError("A reaction does not quote a message");
    }
    const prepared = await this.prepare(
      officialAccountId,
      input,
      message,
      chat,
      now,
    );
    const replyTo = await this.findReply(input, chat);

    return this.deliver(credentials, {
      accountId,
      deviceId,
      to: chat ? { chatId: chat.id } : { phone: input.to.phone ?? "" },
      idempotencyKey,
      requestHash,
      source: input.source,
      sentByUserId: input.userId ?? null,
      templateId: prepared.templateId,
      outgoing: {
        ...prepared.outgoing,
        ...(replyTo && { context: { message_id: replyTo.waMessageId } }),
      },
      content: {
        ...prepared.content,
        ...(replyTo && { quotedWaMessageId: replyTo.waMessageId }),
      },
      hasMedia: prepared.content.media !== undefined,
      media: input.mediaFile ?? null,
      replyToMessageId: replyTo?.id ?? null,
      now,
    });
  }

  /**
   * Sends a message of this device again, as a new one: what it said, to the
   * same chat, under a new key. Only one that failed, and that still has what
   * it sent. The old one stays as it is.
   */
  async resend(
    input: ResendOfficialMessageInput,
  ): Promise<SendOfficialMessageResponseDTO> {
    const { accountId, deviceId, idempotencyKey, messageId } = input;
    const credentials = await this.official.credentials(accountId, deviceId);
    assertKey(idempotencyKey);
    const requestHash = this.cipher.fingerprint(
      JSON.stringify({ resend: messageId }),
    );
    const previous = await this.sends.findByIdempotencyKey(
      deviceId,
      idempotencyKey,
    );
    const original = await this.sends.findSent(accountId, deviceId, messageId);
    if (!original) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    const chat = await this.conversations.findChatById(
      accountId,
      deviceId,
      original.chatId,
    );
    this.assertAllowed({ to: { chatId: original.chatId }, ...input }, chat);
    if (previous) return toResponse(replaySend(previous, requestHash));
    const { id: _id, chatId, status, contentType: _type, ...sent } = original;
    const { outgoing } = sent;
    if (status !== "FAILED" || outgoing === null) {
      throw new ConflictError(
        "Only a message that failed can be sent again",
        undefined,
        ErrorCodes.MESSAGE_NOT_RESENDABLE,
      );
    }
    const now = new Date();
    const isTemplate = outgoing.type === "template";
    if (!isTemplate && !hasWindow(chat?.windowClosesAt ?? null, now)) {
      throw new ConflictError(
        "The 24-hour window is closed",
        undefined,
        ErrorCodes.WINDOW_CLOSED,
      );
    }
    return this.deliver(credentials, {
      ...(sent satisfies Omit<OfficialSendContent, "outgoing">),
      outgoing,
      accountId,
      deviceId,
      to: { chatId },
      idempotencyKey,
      requestHash,
      source: input.source,
      sentByUserId: input.userId ?? null,
      now,
    });
  }

  /** Saves it, asks Meta, and saves what Meta said. */
  private async deliver(
    credentials: OfficialCredentials,
    data: BeginOfficialSend,
  ): Promise<SendOfficialMessageResponseDTO> {
    const { message, isNew, to } = await this.sends.begin(data);
    if (!isNew) return toResponse(replaySend(message, data.requestHash));
    const target: OfficialTarget = {
      accountId: data.accountId,
      deviceId: data.deviceId,
    };
    const send = { id: message.id, outgoing: data.outgoing, ...target };
    await sendNow(message, {
      call: () => {
        const recipient = recipientOf(to);
        if (!recipient) throw new NoRecipientError();
        return this.official.call(credentials, (token) =>
          this.meta.send(
            token,
            credentials.phoneNumberId,
            recipient,
            data.outgoing,
            message.id,
          ),
        );
      },
      complete: (sent) => this.sends.complete(send, sent),
      fail: (failure) => this.sends.fail(send, failure, data.now),
      failureOf,
    });
    // Meta may know the person by another chat: the message went with it.
    const sent = await this.sends.findById(data.accountId, message.id);
    return toResponse(sent ?? { ...message, status: "SERVER_ACK" });
  }

  /** Everything that makes two requests the same one, in a fixed order. */
  private hash({
    to,
    message,
    replyToMessageId,
    mediaUploadId,
  }: SendOfficialMessageInput) {
    return this.cipher.fingerprint(
      JSON.stringify(
        sorted({
          to,
          // An upload is the same file whatever link it was given this time.
          message: mediaUploadId ? withoutMediaUrl(message) : message,
          replyToMessageId,
          mediaUploadId,
        }),
      ),
    );
  }

  /** Null for a phone that has no chat yet. */
  private async findChat({
    accountId,
    deviceId,
    to,
  }: SendOfficialMessageInput): Promise<Chat | null> {
    if (to.phone !== undefined) {
      return this.conversations.findChatByPhone(accountId, deviceId, to.phone);
    }
    const chat = await this.conversations.findChatById(
      accountId,
      deviceId,
      to.chatId,
    );
    if (chat) return chat;
    throw new NotFoundError(
      "Chat not found",
      undefined,
      ErrorCodes.CHAT_NOT_FOUND,
    );
  }

  private assertAllowed(
    {
      to,
      allowedRecipients = [],
    }: Pick<SendOfficialMessageInput, "to" | "allowedRecipients">,
    chat: Chat | null,
  ): void {
    const identities = [chat?.id, chat?.phone, to.phone].map(
      (identity) => identity ?? null,
    );
    if (isAllowedRecipient(allowedRecipients, identities)) return;
    throw new ForbiddenError(
      "This token may not send to this recipient",
      undefined,
      ErrorCodes.RECIPIENT_NOT_ALLOWED,
    );
  }

  private async assertUnchanged(
    { accountId, deviceId, lastMessageId }: SendOfficialMessageInput,
    chat: Chat | null,
  ): Promise<void> {
    if (lastMessageId === undefined) return;
    // Without a chat, the message that the caller read is not in it.
    const recent = chat
      ? await this.conversations.listMessages(accountId, deviceId, {
          chatId: chat.id,
          limit: 1,
        })
      : [];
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
  }: SendOfficialMessageInput): void {
    if (source === "dashboard" || allowMediaUrls || mediaUploadId) return;
    if (mediaOf(message)?.url === undefined) return;
    throw new ForbiddenError(
      "This token may not send files from a URL",
      undefined,
      ErrorCodes.MEDIA_URL_NOT_ALLOWED,
    );
  }

  /** Every account uses the same Meta app, and its ids are just numbers: a
   *  file is sent only by the device that uploaded it, which its signature
   *  says (`officialMediaRef`). Meta refuses one it no longer has. */
  private assertOwnMedia({
    deviceId,
    message,
  }: SendOfficialMessageInput): void {
    const mediaId = mediaOf(message)?.mediaId;
    if (mediaId === undefined) return;
    const sign = (value: string): string => this.cipher.fingerprint(value);
    if (metaMediaIdOf(sign, deviceId, mediaId) !== null) return;
    throw new GoneError(
      "The media is no longer available",
      undefined,
      ErrorCodes.MEDIA_UNAVAILABLE,
    );
  }

  private async prepare(
    officialAccountId: string,
    input: SendOfficialMessageInput,
    message: RequestMessage,
    chat: Chat | null,
    now: Date,
  ): Promise<Prepared> {
    switch (message.type) {
      case "template":
        return this.prepareTemplate(officialAccountId, message);
      case "reaction":
        return this.prepareReaction(input, message, chat, now);
      default:
        return {
          outgoing: toOutgoing(message),
          content: toStoredContent(message),
          templateId: null,
        };
    }
  }

  /** Meta takes a reaction only to a message the person sent in the last 30
   *  days, still there: anything else would be refused after it left. Its
   *  row is never shown (the reaction is on the target, once Meta takes it). */
  private async prepareReaction(
    { accountId, deviceId }: SendOfficialMessageInput,
    message: Extract<RequestMessage, { type: "reaction" }>,
    chat: Chat | null,
    now: Date,
  ): Promise<Prepared> {
    const target = await this.conversations.findMessage(
      accountId,
      deviceId,
      message.messageId,
    );
    const { waMessageId, deletedAt } = target?.toJSON() ?? {};
    if (!target || !waMessageId || target.chatId !== chat?.id) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    const age = now.getTime() - target.sentAt.getTime();
    if (target.fromMe || deletedAt || age > REACTION_DAYS * 24 * HOUR_MS) {
      throw new BadRequestError(
        "An official number reacts only to a message the person sent in the last 30 days",
        undefined,
        ErrorCodes.MESSAGE_NOT_REACTABLE,
      );
    }
    return {
      outgoing: toReactionOutgoing(waMessageId, message.emoji),
      content: {},
      templateId: null,
    };
  }

  private async prepareTemplate(
    officialAccountId: string,
    message: Extract<RequestMessage, { type: "template" }>,
  ): Promise<Prepared> {
    const template = await this.templates.find(
      officialAccountId,
      message.templateId,
    );
    if (!template) {
      throw new NotFoundError(
        "Template not found",
        undefined,
        ErrorCodes.TEMPLATE_NOT_FOUND,
      );
    }
    if (!template.canSend) {
      throw new ConflictError(
        "This template cannot be sent",
        undefined,
        ErrorCodes.TEMPLATE_NOT_SENDABLE,
      );
    }
    const toSend = template.toSend();
    const fill = {
      values: message.variables,
      headerMedia: message.headerMedia,
    };
    if (!isComplete(toSend.parts, fill)) {
      throw new BadRequestError(
        "The values do not match the template",
        undefined,
        ErrorCodes.TEMPLATE_VARIABLES_INVALID,
      );
    }
    return {
      outgoing: toTemplateOutgoing(toSend, fill),
      content: toTemplateContent(toSend, fill),
      templateId: template.id,
    };
  }

  /** Meta's id of the message, which has to be of this chat: an answer copies
   *  what it answers. */
  private async findReply(
    { accountId, deviceId, replyToMessageId }: SendOfficialMessageInput,
    chat: Chat | null,
  ): Promise<{ id: string; waMessageId: string } | null> {
    if (replyToMessageId === undefined) return null;
    const message = await this.conversations.findMessage(
      accountId,
      deviceId,
      replyToMessageId,
    );
    const waMessageId = message?.toJSON().waMessageId;
    if (message && waMessageId && message.chatId === chat?.id) {
      return { id: message.id, waMessageId };
    }
    throw new NotFoundError(
      "Message not found",
      undefined,
      ErrorCodes.MESSAGE_NOT_FOUND,
    );
  }
}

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

/** A BSUID only when there is no phone: some messages need one. */
function recipientOf(to: OfficialIdentity | null): MetaRecipient | null {
  if (!to) return null;
  if (to.phone !== null) return { phone: to.phone };
  return to.bsuid === null ? null : { bsuid: to.bsuid };
}

/** What Meta's answer, or its silence, says. Meta has no idempotency key: a
 *  request that may have arrived is not sent again either. */
function failureOf(error: unknown): SendFailure | null {
  if (error instanceof MetaApiError) {
    return {
      code: error.metaCode,
      reason: error.reason,
      details: error.metaDetails,
      refused: true,
    };
  }
  if (error instanceof MetaUnreachableError) {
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
  OfficialMessage,
  "id" | "chatId" | "status"
>): SendOfficialMessageResponseDTO => ({
  messageId: id,
  chatId,
  status,
});

function mediaOf(
  message: OfficialMessageContent | RequestMessage,
): OfficialMediaSource | undefined {
  if (message.type === "template") return message.headerMedia;
  return "media" in message ? message.media : undefined;
}

function withoutMediaUrl(message: RequestMessage): RequestMessage {
  if (message.type === "template") {
    return message.headerMedia
      ? { ...message, headerMedia: { mediaId: "upload" } }
      : message;
  }
  return "media" in message
    ? { ...message, media: { mediaId: "upload" } }
    : message;
}

/** With its keys in order, at every level. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, sorted(item)]),
  );
}
