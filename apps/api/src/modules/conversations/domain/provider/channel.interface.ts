import type { Readable } from "node:stream";
import type {
  DeviceType,
  MarkChatReadResponseDTO,
  MessageRecipientDTO,
  MessageSource,
  MessageStatus,
  SendButtons,
  SendLinkButton,
  SendList,
  SentMessageDTO,
  SharedContact,
  SharedLocation,
} from "@pingo/shared-types";

/** A file of `POST /media`, with a link the channel fetches it by. The link
 *  is ours: no client chose it, so it needs no permission for URLs. */
export interface SentUpload {
  id: string;
  link: string;
  mimeType: string;
  sizeBytes: number;
  fileName: string | null;
}

/** Where the file of a send is: a URL that the client chose (it needs the
 *  token's permission), or one of its uploads. */
export type ChannelMediaSource =
  { url: string; upload?: undefined } | { upload: SentUpload; url?: undefined };

/** The URL a channel fetches the file from. */
export const mediaLinkOf = (media: ChannelMediaSource): string =>
  media.upload ? media.upload.link : media.url;

/** The kinds of message that carry a file. */
export type ChannelFileType =
  "image" | "audio" | "video" | "document" | "sticker" | "gif";

/** A message any channel may be asked to send. Whether it may is in
 *  `CHANNEL_CAPABILITIES` and `CHANNEL_MEDIA`, checked before the channel sees
 *  it. */
export type ChannelMessage =
  | { type: "text"; text: string }
  | {
      type: ChannelFileType;
      media: ChannelMediaSource;
      caption?: string;
      fileName?: string;
    }
  | { type: "location"; location: SharedLocation }
  | { type: "contacts"; contacts: SharedContact[] }
  | ({ type: "buttons" } & SendButtons)
  | ({ type: "list" } & SendList)
  | ({ type: "cta_url" } & SendLinkButton)
  | { type: "reaction"; emoji: string; targetMessageId: string }
  /** Instagram's big ❤. */
  | { type: "heart" }
  | {
      type: "template";
      templateId: string;
      /** By the template's placeholder, e.g. `body.1`. */
      variables: Record<string, string>;
      headerMedia?: ChannelMediaSource;
    };

/** The file a message sends, if any: its media, or a template's header. */
export const mediaOf = (
  message: ChannelMessage,
): ChannelMediaSource | undefined => {
  if ("media" in message) return message.media;
  if (message.type === "template") return message.headerMedia;
  return undefined;
};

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
  /** Who sent it from the dashboard, for the audit; a token has no user. */
  userId?: string;
}

export interface ChannelDeleteInput {
  accountId: string;
  deviceId: string;
  /** The chat of the message, as the channel names chats (`chatKey`). */
  to: string;
  /** The message, as the chat has it. */
  messageId: string;
  idempotencyKey: string;
  source: MessageSource;
  allowedRecipients: string[];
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
  /** Where a send of this device is; `MESSAGE_NOT_FOUND` when it has none
   *  with this id. */
  findSent(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<SentMessageDTO>;
  /** Raises `MEDIA_UNAVAILABLE` (a `GoneError`) when the channel no longer
   *  has the file. */
  downloadMedia(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<ChannelMedia>;
  /** Takes one of our messages back for everybody, paced like a send. Only
   *  a channel with `deleteForEveryone` has it. */
  deleteForEveryone?(input: ChannelDeleteInput): Promise<ChannelSendResult>;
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
