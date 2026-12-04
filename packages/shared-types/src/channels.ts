import type { DeviceType } from "./devices.js";
import { INSTAGRAM_INTERACTIVE_LIMITS, INSTAGRAM_MEDIA } from "./instagram.js";
import type { MessageStatus } from "./messaging.js";
import type { MessageErrorDTO } from "./meta-errors.js";
import { OFFICIAL_MEDIA, OFFICIAL_VIDEO } from "./official.js";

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
  /** Text with reply buttons: up to 3 on an official number, 13 quick replies
   *  on Instagram (`REPLY_BUTTONS_MAX`). */
  "buttons",
  /** Text with a button that opens a menu of options. */
  "list",
  /** Text with a button that opens a link. */
  "cta_url",
  /** Instagram's heart, which the person sees as a big ❤. No fields. */
  "heart",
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

/** Meta's limits for buttons, lists and link buttons (WhatsApp Cloud API).
 *  Instagram has its own (`INSTAGRAM_INTERACTIVE_LIMITS`). */
export const INTERACTIVE_LIMITS = {
  /** The body of buttons and of a link button. */
  textMax: 1024,
  /** The body of a list. */
  listTextMax: 4096,
  headerMax: 60,
  footerMax: 60,
  buttonsMax: 3,
  buttonTitleMax: 20,
  buttonIdMax: 256,
  /** The label of the button that opens a list or a link. */
  buttonTextMax: 20,
  sectionsMax: 10,
  sectionTitleMax: 24,
  /** In every section together. */
  rowsMax: 10,
  rowIdMax: 200,
  rowTitleMax: 24,
  rowDescriptionMax: 72,
} as const;

/** What buttons, a list and a link button have around their button. */
export interface InteractiveFrame {
  /** The body. */
  text: string;
  /** Text above the body. */
  header?: string | undefined;
  /** Small text below the body. */
  footer?: string | undefined;
}

/** A reply button: the person's choice comes back with its `id`. */
export interface ReplyButton {
  id: string;
  title: string;
}

/** Text with reply buttons, whose titles differ: 1 to 3 on an official number,
 *  up to 13 quick replies on Instagram (`REPLY_BUTTONS_MAX`). */
export interface SendButtons extends InteractiveFrame {
  buttons: ReplyButton[];
}

export interface ListRow {
  id: string;
  title: string;
  description?: string | undefined;
}

export interface ListSection {
  title: string;
  rows: ListRow[];
}

/** Text with a button (`buttonText`) that opens up to 10 options, in 1 to 10
 *  sections. */
export interface SendList extends InteractiveFrame {
  buttonText: string;
  sections: ListSection[];
}

/** Text with a button (`buttonText`) that opens an https link. On Instagram,
 *  a button template, without header or footer. */
export interface SendLinkButton extends InteractiveFrame {
  buttonText: string;
  url: string;
}

/** A file a send names: an upload of `POST /media`, or a URL the channel
 *  fetches. */
export type ChannelMediaRef = { id: string } | { url: string };

/** Who a send goes to: a chat (a group is a chat, by its jid), or a phone, in
 *  E.164 (a new conversation). */
export type ChannelRecipient =
  { chatId: string } | { chatJid: string } | { phone: string };

/** What a send of any channel carries. `reaction` has its own route. */
export type ChannelMessageRequest =
  | { type: "text"; text: string }
  | {
      type: "image" | "video" | "gif";
      media: ChannelMediaRef;
      caption?: string | undefined;
    }
  | { type: "audio" | "sticker"; media: ChannelMediaRef }
  | {
      type: "document";
      media: ChannelMediaRef;
      fileName?: string | undefined;
      caption?: string | undefined;
    }
  | { type: "location"; location: SharedLocation }
  | { type: "contacts"; contacts: SharedContact[] }
  | ({ type: "buttons" } & SendButtons)
  | ({ type: "list" } & SendList)
  | ({ type: "cta_url" } & SendLinkButton)
  | { type: "heart" }
  | {
      type: "template";
      templateId: string;
      variables?: Record<string, string> | undefined;
      headerMedia?: ChannelMediaRef | undefined;
    };

/** `POST /devices/:id/messages` body (dashboard): 202, queued, NOT
 *  delivered (`SentMessageResponseDTO`). */
export interface SendDeviceMessageRequestDTO {
  to: ChannelRecipient;
  message: ChannelMessageRequest;
  /** A message of the same chat, to quote (`quote` in
   *  `CHANNEL_CAPABILITIES`). */
  replyToMessageId?: string;
}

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
    send: [
      "text",
      "image",
      "audio",
      "video",
      "document",
      "sticker",
      // Sent as a video: Meta has no GIF.
      "gif",
      "location",
      "contacts",
      "buttons",
      "list",
      "cta_url",
      "reaction",
      "template",
    ],
    quote: true,
    react: true,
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
    send: [
      "text",
      "image",
      "audio",
      "video",
      // Only a PDF.
      "document",
      // Sent as an image: Instagram has GIFs.
      "gif",
      // As quick replies.
      "buttons",
      // As a button template.
      "cta_url",
      // Only ❤.
      "reaction",
      "heart",
    ],
    quote: true,
    react: true,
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

/** How many reply buttons (`buttons`) one send has at most, per channel that
 *  sends them. */
export const REPLY_BUTTONS_MAX: Readonly<Partial<Record<DeviceType, number>>> =
  {
    WHATSAPP_OFFICIAL: INTERACTIVE_LIMITS.buttonsMax,
    INSTAGRAM: INSTAGRAM_INTERACTIVE_LIMITS.quickRepliesMax,
  };

/** The most any channel takes: what a send of any device may carry before
 *  its channel checks its own limit. */
export const MAX_REPLY_BUTTONS = Math.max(...Object.values(REPLY_BUTTONS_MAX));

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

/** The kind of file a send carries on a channel; null when it carries none. A
 *  GIF is a video file, but on Instagram, where it is an image. */
export const fileKindOfSend = (
  type: ChannelSendType,
  channel: DeviceType,
): MediaKind | null => {
  switch (type) {
    case "image":
    case "audio":
    case "video":
    case "document":
    case "sticker":
      return type;
    case "gif":
      return channel === "INSTAGRAM" ? "image" : "video";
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
    video: { maxBytes: QR_MAX_BYTES, mimeTypes: OFFICIAL_VIDEO.mimeTypes },
    document: {
      maxBytes: QR_MAX_BYTES,
      mimeTypes: OFFICIAL_MEDIA.document.mimeTypes,
    },
    // What WhatsApp takes for an animated sticker; a still one is smaller.
    sticker: { maxBytes: 500 * 1024, mimeTypes: ["image/webp"] },
  },
  WHATSAPP_OFFICIAL: {
    ...OFFICIAL_MEDIA,
    video: OFFICIAL_VIDEO,
    // What Meta takes for an animated sticker; a still one is 100 KB at most.
    sticker: { maxBytes: 500 * 1024, mimeTypes: ["image/webp"] },
  },
  INSTAGRAM: INSTAGRAM_MEDIA,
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
  /** The chat it went to, where the message is from now on. */
  chatId: string | null;
  /** Who WhatsApp delivers it to (QR code only). */
  recipient: { jid: string; phone: string | null; name: string | null } | null;
}

/**
 * The `details` of the error of a send that Meta refused (422,
 * `META_REQUEST_FAILED`) or did not answer (503, `META_UNAVAILABLE`): the
 * message is in the chat, FAILED, and `POST …/messages/:messageId/resend`
 * sends it again. The same key answers with the same error.
 */
export interface FailedSendDetailsDTO {
  messageId: string;
  chatId: string;
  error: MessageErrorDTO;
}

/** `GET /devices/:id/messages/:messageId`: where a send is. */
export interface SentMessageDTO {
  /** The id the send answered with. */
  messageId: string;
  /** The message as the chat has it, for reactions and deletes: the same id.
   *  `null` when what was sent is no message of the chat (a reaction, a
   *  delete for everyone). */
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
