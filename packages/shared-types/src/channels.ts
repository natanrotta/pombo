import type { DeviceType } from "./devices.js";
import { INSTAGRAM_IMAGE } from "./instagram.js";
import type { MessageStatus } from "./messaging.js";
import type { MessageErrorDTO } from "./meta-errors.js";
import { OFFICIAL_MEDIA } from "./official.js";

/** Every kind of message a channel may send. Which ones each channel sends
 *  today is in `CHANNEL_CAPABILITIES`. */
export const CHANNEL_SEND_TYPES = [
  "text",
  "image",
  "audio",
  "video",
  "document",
  "template",
  "reaction",
  "sticker",
  /** A video that plays in a loop, without sound. */
  "gif",
  "location",
  "contacts",
] as const;

export type ChannelSendType = (typeof CHANNEL_SEND_TYPES)[number];

/** A place a send shares. */
export interface SharedLocation {
  latitude: number;
  longitude: number;
  name?: string | undefined;
  address?: string | undefined;
}

/** A contact card a send shares. Phones are digits only. */
export interface SharedContact {
  name: string;
  phones: string[];
}

/** How many contact cards one send shares at most. */
export const MAX_SHARED_CONTACTS = 10;

/** What one type of device can do. The API refuses what is not here, the
 *  dashboard hides it, and the MCP describes it. */
export interface ChannelCapabilities {
  /** The kinds of message it sends. */
  send: readonly ChannelSendType[];
  /** Quotes a message of the same chat. */
  quote: boolean;
  /** Reacts to a message of the same chat. */
  react: boolean;
  /** Takes a sent message back for everybody. */
  deleteForEveryone: boolean;
  /** Sends the read receipts of a chat. */
  markRead: boolean;
  /** Hours after the person's last message during which anything but a
   *  template can be sent. `null`: no window. */
  serviceWindowHours: number | null;
  /** Sends Meta's approved templates. */
  templates: boolean;
  /** Has group chats. */
  groups: boolean;
  /** Comments and mentions arrive as messages of a chat. */
  comments: boolean;
  /** Writing first to somebody is limited per day. */
  firstContactLimit: boolean;
  /** How a tool names a chat: WhatsApp's `jid`, or Pingo's `id`. */
  chatKey: "jid" | "id";
}

export const CHANNEL_CAPABILITIES: Readonly<
  Record<DeviceType, ChannelCapabilities>
> = {
  WHATSAPP: {
    send: [
      "text",
      "image",
      "audio",
      "video",
      "document",
      "reaction",
      "sticker",
      "gif",
      "location",
      "contacts",
    ],
    quote: true,
    react: true,
    deleteForEveryone: true,
    markRead: true,
    serviceWindowHours: null,
    templates: false,
    groups: true,
    comments: false,
    firstContactLimit: true,
    chatKey: "jid",
  },
  WHATSAPP_OFFICIAL: {
    send: ["text", "image", "audio", "document", "template"],
    quote: true,
    react: false,
    deleteForEveryone: false,
    markRead: true,
    serviceWindowHours: 24,
    templates: true,
    groups: false,
    comments: false,
    firstContactLimit: false,
    chatKey: "id",
  },
  INSTAGRAM: {
    send: ["text", "image"],
    quote: true,
    react: false,
    deleteForEveryone: false,
    markRead: true,
    serviceWindowHours: 24,
    templates: false,
    groups: false,
    comments: true,
    firstContactLimit: false,
    chatKey: "id",
  },
};

export const canChannelSend = (
  type: DeviceType,
  messageType: ChannelSendType,
): boolean => CHANNEL_CAPABILITIES[type].send.includes(messageType);

// ------------------------------------------------------------------
// Files. One upload (`POST /media`) serves the three channels; each one takes
// only some types, up to its own size.
// ------------------------------------------------------------------

export const MEDIA_KINDS = [
  "image",
  "audio",
  "video",
  "document",
  "sticker",
] as const;

export type MediaKind = (typeof MEDIA_KINDS)[number];

/** The kind of file a send carries; null when it carries none. A GIF is a
 *  video file. */
export const fileKindOfSend = (type: ChannelSendType): MediaKind | null => {
  switch (type) {
    case "image":
    case "audio":
    case "video":
    case "document":
    case "sticker":
      return type;
    case "gif":
      return "video";
    default:
      return null;
  }
};

export interface MediaRule {
  maxBytes: number;
  mimeTypes: readonly string[];
}

const MB = 1024 * 1024;

/** What the connector holds in memory for one send (`MaxMediaBytes`). */
const QR_MAX_BYTES = 32 * MB;

/** The files each channel sends, by kind. A kind that is not here is not sent
 *  as a file. */
export const CHANNEL_MEDIA: Readonly<
  Record<DeviceType, Partial<Record<MediaKind, MediaRule>>>
> = {
  WHATSAPP: {
    image: {
      maxBytes: QR_MAX_BYTES,
      mimeTypes: OFFICIAL_MEDIA.image.mimeTypes,
    },
    audio: {
      maxBytes: QR_MAX_BYTES,
      mimeTypes: OFFICIAL_MEDIA.audio.mimeTypes,
    },
    video: { maxBytes: QR_MAX_BYTES, mimeTypes: ["video/mp4", "video/3gpp"] },
    document: {
      maxBytes: QR_MAX_BYTES,
      mimeTypes: OFFICIAL_MEDIA.document.mimeTypes,
    },
    // What WhatsApp takes for an animated sticker; a still one is smaller.
    sticker: { maxBytes: 500 * 1024, mimeTypes: ["image/webp"] },
  },
  WHATSAPP_OFFICIAL: OFFICIAL_MEDIA,
  INSTAGRAM: { image: INSTAGRAM_IMAGE },
};

/** Every type an upload may have: what at least one channel sends. Nothing
 *  that a browser would run (svg, html). */
export const UPLOAD_MIME_TYPES: readonly string[] = [
  ...new Set(
    Object.values(CHANNEL_MEDIA).flatMap((rules) =>
      Object.values(rules).flatMap((rule) => [...rule.mimeTypes]),
    ),
  ),
];

/** The largest upload: the largest file any channel sends. */
export const MAX_UPLOAD_BYTES = 100 * MB;

/** The kind of a type that an upload may have; null for any other. */
export const mediaKindOf = (mimeType: string): MediaKind | null => {
  for (const kind of MEDIA_KINDS) {
    const takes = Object.values(CHANNEL_MEDIA).some((rules) =>
      rules[kind]?.mimeTypes.includes(mimeType),
    );
    if (takes) return kind;
  }
  return null;
};

/** `POST /media` 201. The id goes in a send as `media: { id }`. */
export interface MediaUploadDTO {
  id: string;
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  fileName: string | null;
  /** After this, a send with it is refused (`MEDIA_NOT_FOUND`). */
  usableUntil: string;
}

/** `POST /devices/:id/messages` 202: queued, NOT delivered. */
export interface SentMessageResponseDTO {
  messageId: string;
  status: MessageStatus;
  /** The chat it went to; null on the QR code until WhatsApp takes it. */
  chatId: string | null;
  /** Who WhatsApp delivers it to (QR code only). */
  recipient: { jid: string; phone: string | null; name: string | null } | null;
}

/** `GET /devices/:id/messages/:messageId`: where a send is. */
export interface SentMessageDTO {
  /** The id the send answered with. */
  messageId: string;
  /** The message as the chat has it, for reactions and deletes. The same id,
   *  but on the QR code, where it exists once WhatsApp took the send. */
  storedMessageId: string | null;
  chatId: string | null;
  status: MessageStatus;
  /** Why it failed (QR code). */
  failureReason: string | null;
  /** What Meta answered (official, Instagram). */
  error: MessageErrorDTO | null;
  createdAt: string;
  updatedAt: string;
}
