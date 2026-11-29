import type {
  MessageRecipientDTO,
  MessageSource,
  MessageStatusResponseDTO,
  ReviewMessageDTO,
} from "@pingo/shared-types";
import { type MessageStatus } from "../value-object/message-status";
import { type MessageType } from "../value-object/message-type";
import type { OutgoingContent } from "../value-object/outgoing-content";

/** Why a person refused a held message. */
export const REJECTED_REASON = "rejected";

export interface OutboxMessageProps {
  id: string;
  deviceId: string;
  idempotencyKey: string;
  /** Tells an idempotent replay from a key reused for something else. */
  requestHash: string;
  source: MessageSource;
  toJid: string;
  type: MessageType;
  /** null when it cannot be decrypted any more. */
  content: OutgoingContent | null;
  isFirstContact: boolean;
  status: MessageStatus;
  failureReason: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export class OutboxMessage {
  private readonly props: OutboxMessageProps;

  constructor(props: OutboxMessageProps) {
    this.props = props;
  }

  get id(): string {
    return this.props.id;
  }

  get deviceId(): string {
    return this.props.deviceId;
  }

  get requestHash(): string {
    return this.props.requestHash;
  }

  get toJid(): string {
    return this.props.toJid;
  }

  get status(): MessageStatus {
    return this.props.status;
  }

  /** It can be queued again. An UNCERTAIN one may reach the person twice, so
   *  this is always a person's decision. What a person rejected stays so. */
  get canResend(): boolean {
    return (
      this.status === "UNCERTAIN" ||
      (this.status === "FAILED" && this.props.failureReason !== REJECTED_REASON)
    );
  }

  /** The status projection: never the recipient or the content. */
  public toJSON(): MessageStatusResponseDTO {
    return {
      messageId: this.id,
      status: this.status,
      failureReason: this.props.failureReason,
      createdAt: this.props.createdAt.toISOString(),
      updatedAt: this.props.updatedAt.toISOString(),
    };
  }

  /** What a person needs to decide about the message. */
  public toReview(recipient: MessageRecipientDTO): ReviewMessageDTO {
    const { content } = this.props;
    return {
      id: this.id,
      deviceId: this.deviceId,
      recipient,
      type: this.props.type,
      source: this.props.source,
      status: this.status,
      failureReason: this.props.failureReason,
      isFirstContact: this.props.isFirstContact,
      text: content?.text ?? content?.emoji ?? null,
      createdAt: this.props.createdAt.toISOString(),
      expiresAt: this.props.expiresAt.toISOString(),
    };
  }
}
