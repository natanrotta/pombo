import type {
  ChatMessageDTO,
  MessageDeletedScope,
  MessageMediaDTO,
  MessageErrorDTO,
  MessageReactionDTO,
  MessageStatus,
  StoredContent,
  StoredMessageSource,
  StoredMessageType,
} from "@pingo/shared-types";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export interface ChatMessageProps {
  id: string;
  deviceId: string;
  chatId: string;
  /** null in an official chat. */
  chatJid: string | null;
  /** null until Meta accepts an official message. */
  waMessageId: string | null;
  senderName: string | null;
  fromMe: boolean;
  status: MessageStatus | null;
  type: StoredMessageType;
  hasMedia: boolean;
  /** null when it cannot be read. */
  content: StoredContent | null;
  source: StoredMessageSource | null;
  sentAt: Date;
  deliveredAt: Date | null;
  readAt: Date | null;
  playedAt: Date | null;
  failedAt: Date | null;
  error: MessageErrorDTO | null;
  editedAt: Date | null;
  deletedAt: Date | null;
  deletedScope: MessageDeletedScope | null;
  /** One per person, oldest first. */
  reactions: MessageReaction[];
  /** Where its file is; null without one. */
  media: MessageMediaDTO | null;
}

export interface MessageReaction {
  emoji: string;
  fromMe: boolean;
  senderName: string | null;
  reactedAt: Date;
}

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

/** How long after it was sent WhatsApp still takes one of our messages back
 *  for everyone. */
export const DELETE_FOR_EVERYONE_WINDOW_MS = 60 * 60 * 60 * 1000;

/** The refusal of a delete for everyone that `canBeDeletedForEveryone` says
 *  no to. */
export const messageNotDeletable = (): BadRequestError =>
  new BadRequestError(
    "Only a message of ours from the last 60 hours is deleted for everyone",
    undefined,
    ErrorCodes.MESSAGE_NOT_DELETABLE,
  );

/** A message of the inbox, kept for good. */
export class ChatMessage {
  constructor(private readonly props: ChatMessageProps) {}

  get id(): string {
    return this.props.id;
  }

  get chatId(): string {
    return this.props.chatId;
  }

  get chatJid(): string | null {
    return this.props.chatJid;
  }

  get hasMedia(): boolean {
    return this.props.hasMedia;
  }

  get sentAt(): Date {
    return this.props.sentAt;
  }

  get fromMe(): boolean {
    return this.props.fromMe;
  }

  /** Only one of ours, still there, and recent enough. */
  canBeDeletedForEveryone(now: Date): boolean {
    return (
      this.props.fromMe &&
      this.props.deletedAt === null &&
      this.props.waMessageId !== null &&
      now.getTime() - this.sentAt.getTime() <= DELETE_FOR_EVERYONE_WINDOW_MS
    );
  }

  /** Whether a person searching for `term` (already in lower case) would expect
   *  to find this message. */
  matches(term: string): boolean {
    const { text, media, location, contact, contacts, interactive, reply } =
      this.props.content ?? {};
    return [
      text,
      media?.fileName,
      location?.name,
      location?.address,
      contact?.name,
      ...(contacts ?? []).map((card) => card.name),
      ...(interactive?.buttons ?? []).map((button) => button.title),
      reply?.title,
    ].some((value) => value?.toLowerCase().includes(term));
  }

  public toJSON(): ChatMessageDTO {
    return {
      id: this.id,
      chatId: this.chatId,
      chatJid: this.chatJid,
      waMessageId: this.props.waMessageId,
      senderName: this.props.senderName,
      fromMe: this.props.fromMe,
      status: this.props.status,
      type: this.props.type,
      content: this.props.content,
      source: this.props.source,
      sentAt: this.sentAt.toISOString(),
      deliveredAt: iso(this.props.deliveredAt),
      readAt: iso(this.props.readAt),
      playedAt: iso(this.props.playedAt),
      failedAt: iso(this.props.failedAt),
      error: this.props.error,
      editedAt: iso(this.props.editedAt),
      deletedAt: iso(this.props.deletedAt),
      deletedScope: this.props.deletedScope,
      reactions: this.props.reactions.map(
        ({ reactedAt, ...reaction }): MessageReactionDTO => ({
          ...reaction,
          reactedAt: reactedAt.toISOString(),
        }),
      ),
      media: this.props.media,
    };
  }
}
