import type { Readable } from "node:stream";
import type {
  DeviceType,
  MarkChatReadResponseDTO,
  MessageRecipientDTO,
  MessageSource,
  MessageStatus,
} from "@pingo/shared-types";

/** A message any channel may be asked to send. Whether it may is in
 *  `CHANNEL_CAPABILITIES`, checked before the channel sees it. */
export type ChannelMessage =
  | { type: "text"; text: string }
  | {
      type: "image" | "audio" | "video" | "document";
      mediaUrl: string;
      caption?: string;
      fileName?: string;
    }
  | { type: "reaction"; emoji: string; targetMessageId: string };

export interface ChannelSendInput {
  accountId: string;
  deviceId: string;
  /** A chat's key (`jid` or `id`, per `chatKey`) or a phone, digits only. */
  to: string;
  message: ChannelMessage;
  replyToMessageId?: string;
  /** The same key never sends twice. */
  idempotencyKey: string;
  source: MessageSource;
  /** The token's limits; empty for the dashboard. */
  allowedRecipients: string[];
  allowMediaUrls: boolean;
  /** Nothing is sent when the chat has a newer message (CHAT_CHANGED). */
  lastMessageId?: string;
}

/** The answer of a send: queued, not delivered. `recipient` is who WhatsApp
 *  will deliver it to; `chatId` where the official channels put it. */
export interface ChannelSendResult {
  messageId: string;
  status: MessageStatus;
  recipient?: MessageRecipientDTO;
  chatId?: string;
}

export interface ChannelMedia {
  body: Readable;
  /** Declared by whoever sent the file: never trust it to render content. */
  mimeType: string;
  fileName: string | null;
}

/**
 * How one type of device sends, marks as read and opens a file. Each channel
 * module implements it over its own use cases and registers it under
 * `DI_TOKENS.Channel`; nothing outside `ChannelRegistry` picks one by type.
 */
export interface IChannel {
  readonly type: DeviceType;
  send(input: ChannelSendInput): Promise<ChannelSendResult>;
  markRead(
    accountId: string,
    deviceId: string,
    chatKey: string,
    allowedRecipients: string[],
  ): Promise<MarkChatReadResponseDTO>;
  /** Raises `MEDIA_UNAVAILABLE` (a `GoneError`) when the channel no longer
   *  has the file. */
  downloadMedia(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<ChannelMedia>;
  /** The photo of a chat (of the person, or of the group); null when it has
   *  none. A channel without it never has its photos fetched. */
  fetchAvatar?(target: AvatarTarget): Promise<ChannelMedia | null>;
}

/** The chat whose photo is fetched. `accountId` came from the row, not from a
 *  request. */
export interface AvatarTarget {
  accountId: string;
  deviceId: string;
  chatId: string;
  isGroup: boolean;
  /** As the chat has them. */
  jid: string | null;
  phone: string | null;
  igsid: string | null;
  username: string | null;
}
