import type {
  MessageErrorDTO,
  MessageSource,
  MessageStatus,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";
import type { StoredMessageError } from "@modules/conversations/domain/value-object/message-error";
import type { OfficialOutgoing } from "../value-object/official-outgoing";
import type { OfficialIdentity } from "./official-inbox-repository.interface";
import type { OfficialTarget } from "./official-accounts-repository.interface";

/** A message this device sent, or is sending. */
export interface OfficialMessage {
  id: string;
  deviceId: string;
  chatId: string;
  requestHash: string;
  status: MessageStatus;
  error: MessageErrorDTO | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What a message is made of, without who asked for it. */
export interface OfficialSendContent {
  outgoing: OfficialOutgoing;
  content: StoredContent;
  hasMedia: boolean;
  /** The upload whose file it sends: its `message_media` copies it. */
  mediaUploadId: string | null;
  templateId: string | null;
  replyToMessageId: string | null;
}

export interface BeginOfficialSend extends OfficialTarget, OfficialSendContent {
  /** A chat that exists, or the phone (digits) of somebody who may have none. */
  to: { chatId: string } | { phone: string };
  idempotencyKey: string;
  requestHash: string;
  source: MessageSource;
  sentByUserId: string | null;
  now: Date;
}

/** A message of the chat, as it was sent: what sending it again needs. */
export interface SentOfficialMessage extends Omit<
  OfficialSendContent,
  "outgoing"
> {
  id: string;
  chatId: string;
  status: MessageStatus;
  contentType: StoredMessageType;
  /** Null once it was cleared, or when it cannot be read. */
  outgoing: OfficialOutgoing | null;
}

/** The message that a request is sending right now. */
export interface OfficialSend extends OfficialTarget {
  id: string;
  outgoing: OfficialOutgoing;
}

/**
 * The messages an official device sends. Each one is a row of `message` from
 * the moment it is accepted: PENDING while Meta is asked, and then what Meta
 * said. The request that saved it sends it; nothing sends it again by itself.
 */
export interface IOfficialSendsRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  findById(accountId: string, id: string): Promise<OfficialMessage | null>;
  /** A message this device sent, whoever asked for it. */
  findSent(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<SentOfficialMessage | null>;

  // ── The caller has resolved the device ──────────────────────────────────
  findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<OfficialMessage | null>;
  /**
   * Saves the message as PENDING: it is in the chat from then on. `isNew` is
   * false when the key was already used, even by a concurrent request, and
   * then nothing is to be sent. `to` is who the chat belongs to.
   */
  begin(data: BeginOfficialSend): Promise<{
    message: OfficialMessage;
    isNew: boolean;
    to: OfficialIdentity | null;
  }>;
  /** Meta took it. A status may have come first, so this never goes back. */
  complete(
    send: OfficialSend,
    sent: { waMessageId: string; phone: string | null; bsuid: string | null },
  ): Promise<void>;
  /** It is FAILED, with why. `now` is when Meta was asked: a window it says is
   *  closed was closed by then. */
  fail(
    send: Pick<OfficialSend, "id" | "deviceId">,
    error: StoredMessageError,
    now: Date,
  ): Promise<void>;
  /**
   * "Nova conversa": the chat of a phone (digits), found as a send to it would
   * find it (or created), and brought back if it was
   * deleted. It never moves: a chat with no message stays out of the inbox
   * list (`last_message_at` NULL) until its first one, and is opened by its id.
   * The caller resolved the device, by its account.
   */
  openChat(data: {
    accountId: string;
    deviceId: string;
    phone: string;
  }): Promise<string>;

  // ── The files a device uploaded, which only it can send ─────────────────
  saveMedia(deviceId: string, mediaId: string, now: Date): Promise<void>;
  hasMedia(deviceId: string, mediaId: string, since: Date): Promise<boolean>;
  /** System-triggered: the nightly purge. */
  purgeMedia(before: Date): Promise<number>;
}
