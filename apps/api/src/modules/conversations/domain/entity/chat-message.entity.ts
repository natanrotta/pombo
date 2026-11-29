import type {
  ChatMessageDTO,
  DeliveryStatus,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";

export interface ChatMessageProps {
  id: string;
  deviceId: string;
  chatJid: string;
  waMessageId: string;
  senderName: string | null;
  fromMe: boolean;
  status: DeliveryStatus | null;
  type: StoredMessageType;
  hasMedia: boolean;
  /** null when it cannot be decrypted any more. */
  content: StoredContent | null;
  sentAt: Date;
}

/** A message of the short-lived inbox, already decrypted. */
export class ChatMessage {
  constructor(private readonly props: ChatMessageProps) {}

  get id(): string {
    return this.props.id;
  }

  get chatJid(): string {
    return this.props.chatJid;
  }

  get isReaction(): boolean {
    return this.props.type === "reaction";
  }

  get hasMedia(): boolean {
    return this.props.hasMedia;
  }

  get sentAt(): Date {
    return this.props.sentAt;
  }

  /** Whether a person searching for `term` (already in lower case) would expect
   *  to find this message. */
  matches(term: string): boolean {
    const { text, media, location, contact } = this.props.content ?? {};
    return [text, media?.fileName, location?.name, contact?.name].some(
      (value) => value?.toLowerCase().includes(term),
    );
  }

  public toJSON(): ChatMessageDTO {
    return {
      id: this.id,
      chatJid: this.chatJid,
      waMessageId: this.props.waMessageId,
      senderName: this.props.senderName,
      fromMe: this.props.fromMe,
      status: this.props.status,
      type: this.props.type,
      content: this.props.content,
      sentAt: this.sentAt.toISOString(),
    };
  }
}
