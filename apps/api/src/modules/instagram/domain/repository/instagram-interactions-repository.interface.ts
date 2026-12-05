import type {
  InstagramInteractionKind,
  MessageSource,
} from "@pingo/shared-types";
import type {
  InstagramInteraction,
  InstagramReplyProps,
} from "../entity/instagram-interaction.entity";
import type { InstagramTarget } from "./instagram-accounts-repository.interface";

export interface SaveInteractionData {
  kind: InstagramInteractionKind;
  commentId: string | null;
  mediaId: string | null;
  parentId: string | null;
  authorId: string | null;
  username: string | null;
  text: string | null;
  permalink: string | null;
  /** Meta's `media_product_type` of the post, when it says. */
  productType: string | null;
  isOurs: boolean;
  occurredAt: Date;
}

/** A position in the list, newest to oldest. */
export interface InteractionPosition {
  occurredAt: Date;
  id: string;
}

export interface StartReplyData {
  deviceId: string;
  interactionId: string;
  kind: "PUBLIC" | "PRIVATE";
  idempotencyKey: string;
  requestHash: string;
  text: string;
  source: MessageSource;
  sentByUserId: string | null;
  now: Date;
}

/** What Meta answered to a reply: the id of the comment it posted, or of the
 *  direct message it sent and, when it says, of who got it. */
export type SentReply =
  | { kind: "PUBLIC"; commentId: string }
  | { kind: "PRIVATE"; mid: string; person: string | null };

/**
 * Comments and mentions, and what can still be done about them. Each one is a
 * message of the chat of who wrote it (found by @username): its id is the id
 * of that message. An answer is a message of ours that names it
 * (`message.reply_to_message_id`): a `comment` in public, a `text` in private.
 * The CALLER has resolved every device id by account, but on the
 * system-triggered methods.
 */
export interface IInstagramInteractionsRepository {
  list(
    deviceIds: string[],
    filter: {
      kind?: InstagramInteractionKind | undefined;
      before?: InteractionPosition | undefined;
      limit: number;
    },
  ): Promise<InstagramInteraction[]>;
  find(deviceId: string, id: string): Promise<InstagramInteraction | null>;
  /** The ones of the device among `ids`; the others are left out. */
  findMany(deviceId: string, ids: string[]): Promise<InstagramInteraction[]>;
  /** The message that used this key. `interactionId` is null when it is not
   *  an answer to an interaction (the key is of another send). */
  findReplyByKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<(InstagramReplyProps & { interactionId: string | null }) | null>;
  /** Saves the answer as PENDING, in the chat of what it answers, before Meta
   *  is asked. `isNew` is false when the key was used before; then nothing
   *  changed. Raises `INSTAGRAM_REPLY_UNAVAILABLE` when the comment has a
   *  private answer that did not fail, and null when the interaction is gone. */
  startReply(
    target: InstagramTarget,
    data: StartReplyData,
  ): Promise<{
    reply: InstagramReplyProps & { interactionId: string | null };
    isNew: boolean;
  } | null>;
  /** Meta took it: the answer gets Meta's id. A private one goes to the chat
   *  of the person, which takes over the chat of the comment, and takes the
   *  place of its echo when that came first. */
  completeReply(
    target: InstagramTarget,
    id: string,
    sent: SentReply,
    now: Date,
  ): Promise<void>;
  /** The answer becomes FAILED, with why. Nothing posts it again. */
  failReply(
    deviceId: string,
    id: string,
    errorReason: string | null,
    now: Date,
  ): Promise<void>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Once per comment or mention, as a message in the chat of who wrote it
   *  (by username), with the event, which says the chat. One that Meta did
   *  not say who wrote is not kept. One of the account itself raises nothing:
   *  when it answers a comment that is in a chat, it is our message there,
   *  and else it is not kept. Returns whether it was stored; repeating it
   *  changes nothing. */
  save(target: InstagramTarget, data: SaveInteractionData): Promise<boolean>;
  /** The link of a post that an earlier interaction already has. */
  findPermalinkInternal(
    deviceId: string,
    mediaId: string,
  ): Promise<string | null>;
  /** Whether an interaction is already here, before asking Meta about it. */
  existsInternal(
    deviceId: string,
    kind: InstagramInteractionKind,
    externalId: string,
  ): Promise<boolean>;
  /** Whether the account itself posted this comment through Pingo. */
  isOurReplyInternal(deviceId: string, commentId: string): Promise<boolean>;
}
