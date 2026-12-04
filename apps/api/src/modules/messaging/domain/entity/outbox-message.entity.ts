import type {
  MessageSource,
  MessageStatusResponseDTO,
} from "@pingo/shared-types";
import { type MessageStatus } from "../value-object/message-status";
import { type MessageType } from "../value-object/message-type";
import type { OutgoingContent } from "../value-object/outgoing-content";

/** A send of the QR code: a row of `message` that the API queued (PENDING)
 *  and the connector claims, sends and settles. */
export interface OutboxMessageProps {
  id: string;
  deviceId: string;
  /** The chat it is in, from the moment it was accepted. */
  chatId: string;
  idempotencyKey: string;
  /** Tells an idempotent replay from a key reused for something else. */
  requestHash: string;
  source: MessageSource;
  /** The JID of its chat: who the connector sends it to. */
  toJid: string;
  type: MessageType;
  /** null when it cannot be read. */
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

  get chatId(): string {
    return this.props.chatId;
  }

  get type(): MessageType {
    return this.props.type;
  }

  get requestHash(): string {
    return this.props.requestHash;
  }

  /** What it carries; null when what was stored cannot be read, or is gone. */
  get content(): OutgoingContent | null {
    return this.props.content;
  }

  get toJid(): string {
    return this.props.toJid;
  }

  get status(): MessageStatus {
    return this.props.status;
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
}
