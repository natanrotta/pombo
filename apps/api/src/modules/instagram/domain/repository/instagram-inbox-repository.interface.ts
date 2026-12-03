import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";
import type { InstagramMessage } from "../value-object/instagram-webhook";
import type { InstagramEventWork } from "../value-object/instagram-queues";
import type { InstagramTarget } from "./instagram-accounts-repository.interface";

/** `unknown`: it depends on something that is not here yet (a message, or the
 *  result of a send), and may be once Meta's other calls arrive. */
export type InboxOutcome = "done" | "unknown";

/**
 * What Meta POSTed about Instagram, and what it means for the chats. No method
 * has a tenant: they are only for the webhook and the workers, and the caller
 * found the device by what Meta calls it.
 */
export interface IInstagramInboxRepository {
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
  failEvent(failure: QueueFailure<InstagramEventWork>): Promise<void>;
  reopenEvent(eventId: string, now: Date): Promise<boolean>;
  eventState(eventId: string): Promise<WorkState>;
  /** A failed one stays until `failedBefore`: it can still be redriven. */
  purgeEvents(before: Date, failedBefore: Date): Promise<number>;

  // ── The chats ───────────────────────────────────────────────────────────
  /**
   * In one transaction: finds or creates the chat of the person and saves the
   * message, once. A message of the person opens the 24 h window and raises
   * `message.received`. An echo is ours: one that Pingo sent is already here,
   * and one typed elsewhere raises `message.sent`. A deleted one loses its
   * content. `needsProfile`: the chat has no
   * username yet, new or not (a name alone does not join it to the person's
   * comments and mentions).
   */
  saveMessage(
    target: InstagramTarget,
    message: InstagramMessage,
  ): Promise<{ outcome: InboxOutcome; chatId: string; needsProfile: boolean }>;
  /** Only an edit newer than the last one. Without its text, the message is
   *  only marked as edited. */
  saveEdit(
    target: InstagramTarget,
    edit: { peer: string; mid: string; text: string | null; occurredAt: Date },
  ): Promise<InboxOutcome>;
  /** Keeps the newest reaction of the person to a message, on that message:
   *  an older one changes nothing, an unreact deletes it, and it raises
   *  `message.reaction` when it changed. It is not a message: it moves the
   *  chat up, but neither its preview nor the 24 h window. `unknown` when the
   *  person has no chat yet. */
  saveReaction(
    target: InstagramTarget,
    reaction: { peer: string; mid: string; emoji: string; occurredAt: Date },
  ): Promise<InboxOutcome>;
  /**
   * The person saw (READ) or got (DELIVERY_ACK) our messages: each OUTBOUND
   * one of their chat sent up to `watermark`, or named in `mids` (and the ones
   * before it), moves forward to `status`, never back, and keeps the first time
   * it got there (`delivered_at`, `read_at`). `done` also when there is no
   * chat: a receipt has nothing to wait for.
   */
  saveReceipt(
    target: InstagramTarget,
    receipt: {
      peer: string;
      status: "READ" | "DELIVERY_ACK";
      mids: string[];
      watermark: Date;
    },
  ): Promise<InboxOutcome>;
  /** The private answer to a comment, which Meta has accepted: it starts the
   *  chat of the person (`person`, their id in direct messages), or continues
   *  it, and its echo may come before or after. That chat takes over the one
   *  of the comment, which only had the commenter's `username`. Without
   *  `person` (Meta did not say it), it goes to the chat of the comment. */
  saveSentMessage(
    target: InstagramTarget,
    message: {
      person: string | null;
      interactionId: string;
      username: string | null;
      mid: string;
      text: string;
      source: "dashboard" | "api" | "mcp";
      sentByUserId: string | null;
      occurredAt: Date;
    },
  ): Promise<void>;
  /** Our public answer to a comment or a mention, which Meta has accepted
   *  (`commentId` is the new comment): a message of the chat of what it
   *  answers. Nothing when that one is in no chat. Its echo may have come
   *  first: then it only says who posted it. */
  savePublicReply(
    target: InstagramTarget,
    reply: {
      interactionId: string;
      commentId: string;
      text: string;
      source: "dashboard" | "api" | "mcp";
      sentByUserId: string | null;
      occurredAt: Date;
    },
  ): Promise<void>;
  /** What Meta said about the person. A username joins to the chat the one
   *  that only had that username (their comments and mentions), which goes
   *  away, whether the chat already had a name or not. */
  saveProfile(
    deviceId: string,
    chatId: string,
    profile: { name: string | null; username: string | null },
  ): Promise<void>;

  // ── For the dashboard and the tokens. The caller has resolved the device ──
  /** Returns how many. */
  markRead(deviceId: string, chatId: string, now: Date): Promise<number>;
  /** Where the file of a message is; null when it has none. */
  findMediaUrl(deviceId: string, messageId: string): Promise<string | null>;
}
