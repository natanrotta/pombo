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
 * Comments and mentions. They are public and about a post: none of it is a
 * message of a chat. The CALLER has resolved every device id by account, but
 * on the system-triggered methods.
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
  /** Once per comment or mention: the first save adds the event, unless the
   *  account itself wrote it. Repeating it changes nothing. */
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
