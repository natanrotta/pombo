import type {
  MetaErrorReason,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";
import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";
import type { WebhookEventWork } from "../value-object/official-queues";
import type { OfficialTarget } from "./official-accounts-repository.interface";

/** Who is on the other side, with whatever Meta told. At least one of the first
 *  two. They are opaque, but for the phone (digits). */
export interface OfficialIdentity {
  bsuid: string | null;
  phone: string | null;
  username?: string | null;
  name?: string | null;
}

export interface StoredMetaError {
  code: number | null;
  reason: MetaErrorReason | "expired" | "unreadable";
  details: string | null;
}

export interface InboundMessage {
  from: OfficialIdentity;
  waMessageId: string;
  type: StoredMessageType;
  content: StoredContent;
  /** The item of the webhook. */
  raw: unknown;
  media: { mimeType: string | null } | null;
  /** Meta's id of the message it answers. */
  replyToWaMessageId: string | null;
  isForwarded: boolean;
  /** By Meta's clock. */
  occurredAt: Date;
  error: StoredMetaError | null;
  /** A notice of WhatsApp, and not something the person wrote, does not open the
   *  24 h window. */
  opensWindow: boolean;
}

/** A reaction of the person, which is not a message: it is kept on the message
 *  it reacts to. */
export interface InboundReaction {
  from: OfficialIdentity;
  /** Meta's id of the message it reacts to. */
  targetWaMessageId: string;
  /** Empty when the person removed it. */
  emoji: string;
  /** By Meta's clock. */
  occurredAt: Date;
}

const OFFICIAL_RECEIPTS = [
  "SERVER_ACK",
  "DELIVERY_ACK",
  "READ",
  "PLAYED",
  "FAILED",
] as const;

export interface StatusUpdate {
  waMessageId: string;
  /** Our id of the message, when Meta returned it. */
  reference: string | null;
  status: (typeof OFFICIAL_RECEIPTS)[number];
  /** By Meta's clock. */
  occurredAt: Date;
  to: OfficialIdentity | null;
  error: StoredMetaError | null;
  pricing: { category: string | null; type: string | null } | null;
}

export interface IdentityChange {
  previousBsuid: string;
  current: OfficialIdentity;
}

/** What Meta POSTed, and what it means for the chats. No method has a tenant:
 *  they are only for the webhook and the workers. */
export interface IOfficialInboxRepository {
  // ── The webhook ─────────────────────────────────────────────────────────
  /** Null when this exact body is already here. */
  saveEvent(bodyHash: string, payload: string): Promise<string | null>;
  /** Null when it is gone or over. */
  findPendingEvent(
    eventId: string,
  ): Promise<{ payload: string; receivedAt: Date } | null>;
  completeEvent(eventId: string, now: Date): Promise<void>;
  claimPendingEvents(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<{ eventId: string; receivedAt: Date }[]>;
  failEvent(failure: QueueFailure<WebhookEventWork>): Promise<void>;
  reopenEvent(eventId: string, now: Date): Promise<boolean>;
  eventState(eventId: string): Promise<WorkState>;
  /** A failed one stays until `failedBefore`: it can still be redriven. */
  purgeEvents(before: Date, failedBefore: Date): Promise<number>;

  // ── The chats ───────────────────────────────────────────────────────────
  /**
   * In one transaction: finds, creates or merges the chat of the person, saves
   * the message and, only if it was new, moves the dates of the chat, the 24 h
   * window included, and adds the event. Repeating it changes nothing.
   */
  saveInbound(target: OfficialTarget, message: InboundMessage): Promise<void>;
  /**
   * In one transaction: finds or creates the chat of the person, as a message
   * does, moves its dates (a reaction opens the 24 h window too) and keeps the
   * newest reaction of the person to that message, with the event
   * `message.reaction` when it changed. Never a message: the preview of the
   * chat stays. Repeating it changes nothing.
   */
  saveReaction(
    target: OfficialTarget,
    reaction: InboundReaction,
  ): Promise<void>;
  /** Only moves forward, in any order. False when there is no such message. */
  applyStatus(deviceId: string, update: StatusUpdate): Promise<boolean>;
  /** The person changed their number or their id. The chat stays. False when
   *  nobody has either id. */
  changeIdentity(deviceId: string, change: IdentityChange): Promise<boolean>;

  // ── For the dashboard and the tokens. The caller has resolved the device ──
  /** The newest message that was not marked as read. */
  findLastUnread(
    deviceId: string,
    chatId: string,
  ): Promise<{ waMessageId: string; occurredAt: Date } | null>;
  /** Returns how many. */
  markRead(
    deviceId: string,
    chatId: string,
    until: Date,
    now: Date,
  ): Promise<number>;
  /** The message as it came from Meta or went there; null when there is none. */
  findRaw(deviceId: string, messageId: string): Promise<unknown>;
}
