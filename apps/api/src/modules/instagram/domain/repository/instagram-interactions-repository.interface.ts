import type {
  InstagramInteractionKind,
  MessageSource,
  MessageStatus,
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
}

/**
 * Comments and mentions, and what can still be done about them. Each one is
 * also a message of the chat of who wrote it (found by @username), linked by
 * `messageId`. The CALLER has resolved every device id by account, but on the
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
  setHidden(deviceId: string, id: string, hidden: boolean): Promise<void>;
  findReplyByKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<(InstagramReplyProps & { interactionId: string }) | null>;
  /** Saves the answer as SENDING, before Meta is asked. `isNew` is false when
   *  the key was used before; then nothing changed. Raises
   *  `INSTAGRAM_REPLY_UNAVAILABLE` when the comment has a private answer. */
  startReply(
    data: StartReplyData,
  ): Promise<{ reply: InstagramReplyProps; isNew: boolean }>;
  finishReply(
    id: string,
    result: {
      status: MessageStatus;
      externalId: string | null;
      errorReason: string | null;
    },
  ): Promise<void>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** Once per comment or mention, with its message in the chat of who wrote
   *  it (by username; none when Meta did not say who) and the event, which
   *  says the chat. One of the account itself raises nothing: when it answers
   *  a comment that is in a chat, it is our message there. Repeating it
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
  /** An answer still SENDING since `before` lost its result (a restart while
   *  Meta was asked): it becomes UNCERTAIN, never posted again by itself. */
  settleStaleRepliesInternal(before: Date): Promise<number>;
  purge(before: Date): Promise<number>;
}
