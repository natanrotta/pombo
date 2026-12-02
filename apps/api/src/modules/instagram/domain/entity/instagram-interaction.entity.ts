import {
  INSTAGRAM_PRIVATE_REPLY_DAYS,
  type InstagramInteractionDTO,
  type InstagramInteractionKind,
  type InstagramReplyDTO,
} from "@pingo/shared-types";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface InstagramReplyProps {
  id: string;
  kind: "PUBLIC" | "PRIVATE";
  text: string;
  source: InstagramReplyDTO["source"];
  status: InstagramReplyDTO["status"];
  requestHash: string;
  errorReason: string | null;
  createdAt: Date;
}

export interface InstagramInteractionProps {
  id: string;
  deviceId: string;
  kind: InstagramInteractionKind;
  commentId: string | null;
  mediaId: string | null;
  parentId: string | null;
  username: string | null;
  text: string | null;
  permalink: string | null;
  isOurs: boolean;
  isHidden: boolean;
  occurredAt: Date;
  replies: InstagramReplyProps[];
  /** Its message, and the chat it is in. */
  messageId: string | null;
  chatId: string | null;
}

/** A comment or a mention, and what can still be done about it. */
export class InstagramInteraction {
  constructor(private readonly props: InstagramInteractionProps) {}

  get id(): string {
    return this.props.id;
  }

  get deviceId(): string {
    return this.props.deviceId;
  }

  get kind(): InstagramInteractionKind {
    return this.props.kind;
  }

  get commentId(): string | null {
    return this.props.commentId;
  }

  get mediaId(): string | null {
    return this.props.mediaId;
  }

  get occurredAt(): Date {
    return this.props.occurredAt;
  }

  get username(): string | null {
    return this.props.username;
  }

  get chatId(): string | null {
    return this.props.chatId;
  }

  /** Meta answers a comment of the account itself, and a mention, only in the
   *  post. A live has no answers there. */
  get canReplyInPublic(): boolean {
    if (this.props.isOurs) return false;
    if (this.kind === "COMMENT") return this.commentId !== null;
    return this.kind === "MENTION" && this.mediaId !== null;
  }

  /** One message to who commented, within 7 days. After a live, Meta refuses
   *  it, and only Meta knows when it ended. */
  canReplyInPrivate(now: Date): boolean {
    if (this.props.isOurs || this.kind === "MENTION") return false;
    if (this.commentId === null) return false;
    if (
      now.getTime() - this.occurredAt.getTime() >
      INSTAGRAM_PRIVATE_REPLY_DAYS * DAY_MS
    ) {
      return false;
    }
    return !this.props.replies.some(
      (reply) => reply.kind === "PRIVATE" && reply.status !== "FAILED",
    );
  }

  /** Only a comment on a post of the account, and never on a live. */
  get canHide(): boolean {
    return this.kind === "COMMENT" && this.commentId !== null;
  }

  public toJSON(now: Date): InstagramInteractionDTO {
    return {
      id: this.id,
      deviceId: this.deviceId,
      kind: this.kind,
      commentId: this.commentId,
      mediaId: this.mediaId,
      parentId: this.props.parentId,
      username: this.props.username,
      text: this.props.text,
      permalink: this.props.permalink,
      isHidden: this.props.isHidden,
      occurredAt: this.occurredAt.toISOString(),
      canReplyInPublic: this.canReplyInPublic,
      canReplyInPrivate: this.canReplyInPrivate(now),
      canHide: this.canHide,
      replies: this.props.replies.map((reply) => ({
        id: reply.id,
        kind: reply.kind,
        text: reply.text,
        source: reply.source,
        status: reply.status,
        errorReason: reply.errorReason,
        createdAt: reply.createdAt.toISOString(),
      })),
      messageId: this.props.messageId,
      chatId: this.chatId,
    };
  }
}
