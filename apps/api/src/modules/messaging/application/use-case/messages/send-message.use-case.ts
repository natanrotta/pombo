import { inject, injectable } from "tsyringe";
import type {
  MessageRecipientDTO,
  MessageSource,
  SendMessageResponseDTO,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { Chat } from "@modules/conversations/domain/entity/chat.entity";
import { messageNotDeletable } from "@modules/conversations/domain/entity/chat-message.entity";
import { isAllowedRecipient } from "@modules/conversations/domain/value-object/allowed-recipients";
import { hasReadLatest } from "@modules/conversations/domain/value-object/last-read";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { Device } from "@modules/devices/domain/entity/device.entity";
import type { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { OutboxMessage } from "@modules/messaging/domain/entity/outbox-message.entity";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import {
  isClientMediaUrl,
  toContent,
  toPreview,
  sentFileOfOutgoing,
  uploadIdOf,
  type OutgoingMessage,
} from "@modules/messaging/domain/value-object/outgoing-content";
import {
  buildUserJid,
  isGroupJid,
  phoneOfJid,
  toDigits,
} from "@modules/messaging/domain/value-object/wa-jid";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const HOUR_MS = 60 * 60 * 1000;
/** The key is part of a database index, which limits its size. */
const MAX_IDEMPOTENCY_KEY_LENGTH = 200;
const FIRST_CONTACT_WINDOW_MS = 24 * HOUR_MS;

/** A typed phone number, or a chat id of the inbox. */
export type SendRecipient =
  { phone: string; chatJid?: never } | { chatJid: string; phone?: never };

export interface SendMessageInput {
  accountId: string;
  deviceId: string;
  recipient: SendRecipient;
  message: OutgoingMessage;
  idempotencyKey: string;
  source: MessageSource;
  /** Who sends it from the dashboard. */
  userId?: string | undefined;
  /** Limits of the API token: phones (digits) or chat JIDs. Empty or absent
   *  means anyone. */
  allowedRecipients?: string[] | undefined;
  /** Whether the API token may send a file from a URL. The dashboard always
   *  may. */
  allowMediaUrls?: boolean | undefined;
  /** The newest message of the chat that the caller read. A newer one refuses
   *  the send, because the answer did not take it into account. */
  lastMessageId?: string | undefined;
}

/** Who asks for a send to be queued again, and which one. */
export interface ResendMessageInput {
  accountId: string;
  deviceId: string;
  messageId: string;
  idempotencyKey: string;
  source: MessageSource;
  userId?: string | undefined;
  allowedRecipients?: string[] | undefined;
}

interface Recipient {
  jid: string;
  phone: string | null;
  chat: Chat | null;
  /** What the caller typed, when it was a phone. */
  typedPhone: string | null;
}

/**
 * The only way to send, for the dashboard, the REST API and MCP alike. It
 * decides whether a message may go and saves it as PENDING in its chat, which
 * is the queue; the connector paces and sends.
 * Every rule that protects the number is here, on the server: an agent cannot
 * talk its way around one.
 */
@injectable()
export class SendMessageUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ConversationsRepository)
    private readonly conversations: IConversationsRepository,
    @inject(DI_TOKENS.OutboxRepository)
    private readonly outbox: IOutboxRepository,
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
    @inject(DI_TOKENS.SecretCipher)
    private readonly cipher: IContentCipher,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
  ) {}

  async execute(input: SendMessageInput): Promise<SendMessageResponseDTO> {
    const device = await this.devicesRepository.findById(
      input.accountId,
      input.deviceId,
    );
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }

    this.assertMedia(input);

    assertKey(input.idempotencyKey);

    // Before any lookup on WhatsApp: a replay must succeed even if the device is
    // now offline or the number reached its limits.
    const requestHash = this.hash(input);
    const previous = await this.outbox.findByIdempotencyKey(
      device.id,
      input.idempotencyKey,
    );
    if (previous) return this.replay(previous, requestHash, input);

    const recipient = await this.resolve(device, input);
    this.assertAllowed(recipient, input.allowedRecipients);
    await this.assertReferences(
      device,
      recipient.jid,
      input.message,
      new Date(),
    );
    await this.assertUnchanged(device, recipient.chat, input.lastMessageId);

    const now = Date.now();
    // Taking one of ours back writes to nobody new.
    const isFirstContact =
      input.message.type !== "revoke" &&
      !isGroupJid(recipient.jid) &&
      !recipient.chat?.hasWritten;
    if (isFirstContact && device.isOutreachPaused(new Date(now))) {
      throw new TooManyRequestsError(
        "WhatsApp restricted first contacts from this number",
        undefined,
        ErrorCodes.OUTREACH_PAUSED,
      );
    }

    const result = await this.outbox.enqueue({
      deviceId: device.id,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      source: input.source,
      sentByUserId: input.userId ?? null,
      toJid: recipient.jid,
      phone: recipient.phone,
      type: input.message.type,
      content: toContent(input.message),
      stored: toPreview(input.message),
      replyToMessageId:
        "quotedMessageId" in input.message
          ? (input.message.quotedMessageId ?? null)
          : null,
      media: sentFileOfOutgoing(input.message),
      expiresAt: new Date(now + this.config.OUTBOX_TTL_HOURS * HOUR_MS),
      firstContact: isFirstContact
        ? {
            limit: this.config.FIRST_CONTACTS_PER_DAY,
            since: new Date(now - FIRST_CONTACT_WINDOW_MS),
          }
        : null,
    });
    switch (result.kind) {
      case "existing":
        return this.replay(result.message, requestHash, input);
      case "first-contact-limit":
        throw new TooManyRequestsError(
          "Daily limit of first contacts reached",
          undefined,
          ErrorCodes.FIRST_CONTACT_LIMIT,
        );
      case "created":
        return {
          messageId: result.message.id,
          status: result.message.status,
          chatId: result.message.chatId,
          recipient: {
            jid: recipient.jid,
            phone: recipient.phone,
            name: recipient.chat?.name ?? null,
          },
        };
    }
  }

  /**
   * Queues a send of this device again, as a new one: what it carried, to the
   * same chat, under a new key. Only one that failed (never one whose outcome
   * is unknown: that could arrive twice), and that still has what it carried.
   * The old one stays as it is. Every limit of a send applies again.
   */
  async resend(input: ResendMessageInput): Promise<SendMessageResponseDTO> {
    const { accountId, messageId, idempotencyKey } = input;
    const device = await this.devicesRepository.findById(
      accountId,
      input.deviceId,
    );
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    assertKey(idempotencyKey);
    const requestHash = this.cipher.fingerprint(
      JSON.stringify({ resend: messageId }),
    );
    const previous = await this.outbox.findByIdempotencyKey(
      device.id,
      idempotencyKey,
    );
    const original = await this.outbox.findQueued(
      accountId,
      device.id,
      messageId,
    );
    if (!original) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    const { message } = original;
    const chat = await this.conversations.findChat(
      accountId,
      device.id,
      message.toJid,
    );
    const recipient = describeRecipient(message.toJid, chat);
    this.assertAllowed(
      { ...recipient, typedPhone: null },
      input.allowedRecipients,
    );
    if (previous) {
      if (previous.requestHash !== requestHash) throw keyConflict();
      return toResponse(previous, recipient);
    }
    const { content } = message;
    if (message.status !== "FAILED" || content === null) {
      throw new ConflictError(
        "Only a message that failed can be sent again",
        undefined,
        ErrorCodes.MESSAGE_NOT_RESENDABLE,
      );
    }
    const now = Date.now();
    const isFirstContact =
      message.type !== "revoke" &&
      !isGroupJid(message.toJid) &&
      !chat?.hasWritten;
    if (isFirstContact && device.isOutreachPaused(new Date(now))) {
      throw new TooManyRequestsError(
        "WhatsApp restricted first contacts from this number",
        undefined,
        ErrorCodes.OUTREACH_PAUSED,
      );
    }
    const result = await this.outbox.enqueue({
      deviceId: device.id,
      idempotencyKey,
      requestHash,
      source: input.source,
      sentByUserId: input.userId ?? null,
      toJid: message.toJid,
      phone: recipient.phone,
      type: message.type,
      content,
      stored: original.stored,
      replyToMessageId: original.replyToMessageId,
      media: original.media,
      expiresAt: new Date(now + this.config.OUTBOX_TTL_HOURS * HOUR_MS),
      firstContact: isFirstContact
        ? {
            limit: this.config.FIRST_CONTACTS_PER_DAY,
            since: new Date(now - FIRST_CONTACT_WINDOW_MS),
          }
        : null,
    });
    if (result.kind === "first-contact-limit") {
      throw new TooManyRequestsError(
        "Daily limit of first contacts reached",
        undefined,
        ErrorCodes.FIRST_CONTACT_LIMIT,
      );
    }
    if (
      result.kind === "existing" &&
      result.message.requestHash !== requestHash
    ) {
      throw keyConflict();
    }
    return toResponse(result.message, recipient);
  }

  /** Everything that makes two requests the same one. */
  private hash({ recipient, message }: SendMessageInput): string {
    const to =
      recipient.phone === undefined
        ? recipient.chatJid
        : toDigits(recipient.phone);
    // An upload is the same file whatever link it was given this time.
    const upload = uploadIdOf(message);
    const content = Object.entries({
      ...toContent(message),
      ...(upload && { media: `upload:${upload}` }),
    })
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return this.cipher.fingerprint(JSON.stringify([to, message.type, content]));
  }

  private async replay(
    message: OutboxMessage,
    requestHash: string,
    input: SendMessageInput,
  ): Promise<SendMessageResponseDTO> {
    if (message.requestHash !== requestHash) throw keyConflict();
    const chat = await this.conversations.findChat(
      input.accountId,
      message.deviceId,
      message.toJid,
    );
    const recipient = describeRecipient(message.toJid, chat);
    // The key may have been used by another token, with other limits.
    this.assertAllowed(
      { ...recipient, typedPhone: typedPhone(input.recipient) },
      input.allowedRecipients,
    );
    return toResponse(message, recipient);
  }

  private async resolve(
    device: Device,
    { recipient, allowedRecipients }: SendMessageInput,
  ): Promise<Recipient> {
    if (recipient.chatJid !== undefined) {
      const jid = recipient.chatJid;
      const chat = await this.conversations.findChat(
        device.accountId,
        device.id,
        jid,
      );
      // A group may not have spoken yet. A person's id, though, can only come
      // from a chat: an invented one would be an unchecked first contact.
      if (!chat && !isGroupJid(jid)) {
        throw new NotFoundError(
          "Chat not found",
          undefined,
          ErrorCodes.CHAT_NOT_FOUND,
        );
      }
      return { jid, phone: chat?.phone ?? null, chat, typedPhone: null };
    }

    const typed = toDigits(recipient.phone);
    const known = await this.conversations.findChatByPhone(
      device.accountId,
      device.id,
      typed,
    );
    if (known?.jid) {
      return {
        jid: known.jid,
        phone: known.phone,
        chat: known,
        typedPhone: typed,
      };
    }
    // Before asking WhatsApp. Lookups look like spam, and the answer would tell
    // a limited token who is on WhatsApp.
    this.assertAllowed(
      { jid: buildUserJid(typed), phone: typed, typedPhone: typed },
      allowedRecipients,
    );
    if (!device.isConnected || !this.gateway.isEnabled()) {
      // It is checked when the connector sends it.
      return {
        jid: buildUserJid(typed),
        phone: typed,
        chat: null,
        typedPhone: typed,
      };
    }
    const found = await this.gateway.resolveRecipient(device.id, typed);
    if (!found) {
      throw new NotFoundError(
        "This number is not on WhatsApp",
        undefined,
        ErrorCodes.NUMBER_NOT_ON_WHATSAPP,
      );
    }
    // The number can exist under another form than the one typed, and that one
    // can already have a chat.
    const chat = await this.conversations.findChat(
      device.accountId,
      device.id,
      found.jid,
    );
    return { jid: found.jid, phone: found.phone, chat, typedPhone: typed };
  }

  /**
   * Fetching a URL sends whatever is written in it to its owner. That is how a
   * message that tricks an agent would leak the other conversations.
   */
  private assertMedia(input: SendMessageInput): void {
    if (input.source === "dashboard" || input.allowMediaUrls) return;
    if (!isClientMediaUrl(input.message)) return;
    throw new ForbiddenError(
      "This token may not send files from a URL",
      undefined,
      ErrorCodes.MEDIA_URL_NOT_ALLOWED,
    );
  }

  private assertAllowed(
    { jid, phone, typedPhone }: Omit<Recipient, "chat">,
    allowedRecipients: string[] = [],
  ): void {
    if (isAllowedRecipient(allowedRecipients, [jid, phone, typedPhone])) return;
    throw new ForbiddenError(
      "This token may not send to this recipient",
      undefined,
      ErrorCodes.RECIPIENT_NOT_ALLOWED,
    );
  }

  /**
   * A quoted message is copied into the new one, so it must come from the same
   * chat. Otherwise quoting would carry what one person wrote to another. Only
   * one of ours, recent enough, is deleted for everyone.
   */
  private async assertReferences(
    device: Device,
    chatJid: string,
    message: OutgoingMessage,
    now: Date,
  ): Promise<void> {
    const id =
      message.type === "reaction" || message.type === "revoke"
        ? message.targetMessageId
        : message.quotedMessageId;
    if (id === undefined) return;
    const referenced = await this.conversations.findMessage(
      device.accountId,
      device.id,
      id,
    );
    if (referenced?.chatJid !== chatJid) {
      throw new NotFoundError(
        "Message not found",
        undefined,
        ErrorCodes.MESSAGE_NOT_FOUND,
      );
    }
    if (message.type === "revoke" && !referenced.canBeDeletedForEveryone(now)) {
      throw messageNotDeletable();
    }
  }

  /**
   * Without this, somebody who writes while an agent thinks would look answered,
   * and an answer typed on the phone meanwhile would be followed by another one.
   */
  private async assertUnchanged(
    device: Device,
    chat: Chat | null,
    lastMessageId: string | undefined,
  ): Promise<void> {
    if (lastMessageId === undefined) return;
    // Without a chat, the message that the caller read is not in it.
    const recent = chat
      ? await this.conversations.listMessages(device.accountId, device.id, {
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
}

const keyConflict = (): ConflictError =>
  new ConflictError(
    "This Idempotency-Key was already used with a different payload",
    undefined,
    ErrorCodes.IDEMPOTENCY_KEY_CONFLICT,
  );

function assertKey(idempotencyKey: string): void {
  if (
    idempotencyKey.length > 0 &&
    idempotencyKey.length <= MAX_IDEMPOTENCY_KEY_LENGTH
  ) {
    return;
  }
  throw new BadRequestError(
    `The idempotency key must have 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
    undefined,
    ErrorCodes.BAD_REQUEST,
  );
}

const toResponse = (
  message: OutboxMessage,
  recipient: MessageRecipientDTO,
): SendMessageResponseDTO => ({
  messageId: message.id,
  status: message.status,
  chatId: message.chatId,
  recipient,
});

const typedPhone = ({ phone }: SendRecipient): string | null =>
  phone === undefined ? null : toDigits(phone);

export const describeRecipient = (
  jid: string,
  chat: Chat | null,
): MessageRecipientDTO => ({
  jid,
  phone: chat?.phone ?? phoneOfJid(jid),
  name: chat?.name ?? null,
});
