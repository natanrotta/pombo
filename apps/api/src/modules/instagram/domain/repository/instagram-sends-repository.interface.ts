import type {
  MessageErrorDTO,
  MessageSource,
  MessageStatus,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";
import type { SentFile } from "@modules/conversations/domain/provider/channel.interface";
import type { StoredMessageError } from "@modules/conversations/domain/value-object/message-error";
import type { InstagramOutgoing } from "../provider/instagram-graph-api.interface";

/** A send: a message of the chat, or a reaction, whose row is never shown as
 *  one (it shows on its target once Meta takes it). */
export interface InstagramSentMessage {
  id: string;
  deviceId: string;
  chatId: string;
  isReaction: boolean;
  requestHash: string;
  status: MessageStatus;
  error: MessageErrorDTO | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What a send is made of, without who asked for it. */
export interface InstagramSendContent {
  outgoing: InstagramOutgoing;
  /** The type the chat stores it as; a reaction's row is a `reaction`. */
  contentType: StoredMessageType | "reaction";
  content: StoredContent;
  /** Its own copy of the upload it sends, which it keeps; null for a file
   *  that Meta fetches from a URL, which is not kept. */
  media: SentFile | null;
  replyToMessageId: string | null;
}

export interface BeginInstagramSend extends InstagramSendContent {
  accountId: string;
  deviceId: string;
  chatId: string;
  idempotencyKey: string;
  requestHash: string;
  source: MessageSource;
  sentByUserId: string | null;
  now: Date;
}

/** A message of the chat, as it was sent: what sending it again needs. */
export interface StoredInstagramSend extends Omit<
  InstagramSendContent,
  "outgoing"
> {
  id: string;
  chatId: string;
  status: MessageStatus;
  /** Null once it was cleared, or when it cannot be read. */
  outgoing: InstagramOutgoing | null;
}

/** The send that a request is making right now. */
export interface InstagramSend {
  id: string;
  deviceId: string;
  outgoing: InstagramOutgoing;
}

export type InstagramSendError = StoredMessageError;

/**
 * What an Instagram device sends. Each send is a row of `message` from the
 * moment it is accepted: PENDING while Meta is asked, and then what Meta said.
 * The request that saved it sends it; nothing sends it again by itself.
 */
export interface IInstagramSendsRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  findById(accountId: string, id: string): Promise<InstagramSentMessage | null>;
  /** Something this device sent, whoever asked for it. */
  findSent(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<StoredInstagramSend | null>;

  // ── The caller has resolved the device ──────────────────────────────────
  findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<InstagramSentMessage | null>;
  /**
   * Saves it as PENDING: a message is in the chat from then on. `isNew` is
   * false when the key was already used, even by a concurrent request, and
   * then nothing is to be sent. `to` is the person; null when Meta has nobody
   * to send to.
   */
  begin(data: BeginInstagramSend): Promise<{
    message: InstagramSentMessage;
    isNew: boolean;
    to: string | null;
  }>;
  /** Meta took it. Its echo may have come first and settled the send, with
   *  the id that Meta names from then on: that one stays, and nothing is told
   *  again. An echo stored as typed elsewhere under this same `mid` gives its
   *  place to the send. A reaction has no `mid`: from then on its target shows
   *  it, as ours. */
  complete(send: InstagramSend, mid: string | null): Promise<void>;
  /** It is FAILED, with why. `now` is when Meta was asked: a window it says is
   *  closed was closed by then. */
  fail(
    send: Pick<InstagramSend, "id" | "deviceId">,
    error: InstagramSendError,
    now: Date,
  ): Promise<void>;
}
