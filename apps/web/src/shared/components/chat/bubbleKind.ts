import type {
  ChatMessageDTO,
  DeviceType,
  MessageStatus,
  StoredContent,
  StoredMedia,
  StoredMessageType,
} from "@pingo/shared-types";

/** What a bubble needs of a message. The rest of `ChatMessageDTO` (ids, the
 *  file's row) belongs to whoever lists the messages. */
export type BubbleMessage = Pick<
  ChatMessageDTO,
  | "type"
  | "content"
  | "fromMe"
  | "status"
  | "sentAt"
  | "editedAt"
  | "deletedAt"
  | "deletedScope"
  | "reactions"
  | "error"
  | "senderName"
>;

/**
 * How a message is drawn. It is finer than `StoredMessageType`: a GIF is a
 * video or an image that loops, a voice note is an audio, the person's choice
 * among buttons is an `interactive` with a `reply`, and an Instagram story
 * reply is a text with a context. Instagram's big heart is stored as a text
 * that is only "❤️" (`isInstagramHeart`).
 */
export const BUBBLE_KINDS = [
  "text",
  "image",
  "video",
  "gif",
  "audio",
  "voice",
  "document",
  "sticker",
  "location",
  "contacts",
  "template",
  "buttons",
  "list",
  "cta_url",
  "reply",
  "comment",
  "mention",
  "share",
  "story_reply",
  "story_mention",
  "heart",
  "deleted",
  "unsupported",
  "system",
] as const;

export type BubbleKind = (typeof BUBBLE_KINDS)[number];

/** The kinds drawn without a bubble around them. */
export const FRAMELESS_KINDS: ReadonlySet<BubbleKind> = new Set([
  "sticker",
  "heart",
  "system",
]);

/** The kinds that draw their picture edge to edge (the bubble's padding
 *  shrinks to a thin frame). */
export const MEDIA_KINDS: ReadonlySet<BubbleKind> = new Set([
  "image",
  "video",
  "gif",
]);

/** What Instagram's big heart is stored as: a text that is only the emoji
 *  (the API's `HEART_TEXT` on a send, `INSTAGRAM_HEART_TEXT` on a receive).
 *  The bare heart, without the emoji selector, is accepted too. */
const HEART_TEXTS = new Set(["\u2764\ufe0f", "\u2764"]);

/** The big heart of Instagram: a text that is only "❤️", on an Instagram chat
 *  (or with Instagram's context). The same text on WhatsApp is a text. */
export function isInstagramHeart(
  content: StoredContent,
  channel: DeviceType | undefined,
): boolean {
  const isInstagram =
    channel === "INSTAGRAM" || content.instagram !== undefined;
  return (
    isInstagram &&
    !content.media &&
    content.text !== undefined &&
    HEART_TEXTS.has(content.text.trim())
  );
}

/**
 * How a message is drawn, from the DTO alone. `channel` is the type of the
 * chat's device (`ChatDTO.type`): only Instagram has a heart. A message that
 * cannot be read (`content: null`), of a type this build does not know, or
 * missing the part its kind draws (a location without its place, a text
 * without its text) is drawn as its text or as unsupported, never as an empty
 * bubble.
 */
export function resolveBubbleKind(
  message: Pick<BubbleMessage, "type" | "content" | "deletedAt">,
  channel?: DeviceType,
): BubbleKind {
  if (message.deletedAt) return "deleted";
  if (message.content === null) return "unsupported";
  const content = message.content ?? {};
  const kind = kindOfType(message.type, content, channel);
  if (hasBody(kind, content)) return kind;
  return content.text ? "text" : "unsupported";
}

/** Whether a kind has what it draws. A media kind always has: without its
 *  file it keeps the place with a tile. */
function hasBody(kind: BubbleKind, content: StoredContent): boolean {
  switch (kind) {
    case "text":
    case "system":
      return Boolean(content.text);
    case "location":
      return Boolean(content.location);
    case "contacts":
      return Boolean(content.contacts?.length || content.contact);
    case "buttons":
    case "list":
    case "cta_url":
      return Boolean(
        content.text ||
        content.interactive?.header ||
        content.interactive?.buttons?.length ||
        content.interactive?.list,
      );
    default:
      return true;
  }
}

function kindOfType(
  type: StoredMessageType,
  content: StoredContent,
  channel: DeviceType | undefined,
): BubbleKind {
  const context = content.instagram?.context;

  switch (type) {
    case "image":
    case "video":
      if (content.media?.gif) return "gif";
      return type;
    case "audio":
      return content.media?.voice ? "voice" : "audio";
    case "document":
    case "sticker":
    case "location":
    case "template":
    case "comment":
    case "mention":
    case "unsupported":
    case "system":
      return type;
    case "share":
      return "share";
    case "contact":
      return "contacts";
    case "interactive":
      if (content.reply) return "reply";
      switch (content.interactive?.kind) {
        case "list":
          return "list";
        case "cta_url":
          return "cta_url";
        default:
          return "buttons";
      }
    case "reaction":
      // A reaction is shown on the message it reacts to. A stray row that
      // carries one has nothing to draw by itself.
      return "unsupported";
    case "text":
      if (isInstagramHeart(content, channel)) return "heart";
      // An ad's first message (`ad`) and a click-to-WhatsApp `referral` are
      // drawn as their text.
      if (context === "story_reply") return "story_reply";
      if (context === "story_mention") return "story_mention";
      if (context === "share") return "share";
      return "text";
    default:
      // A type newer than this build: its text if it has one.
      return content.text ? "text" : "unsupported";
  }
}

/** The tick a message we sent carries. `null`: a received one, or unknown. */
export type BubbleTick =
  "pending" | "sent" | "delivered" | "read" | "played" | "failed";

export function tickOf(
  status: MessageStatus | null,
  fromMe: boolean,
): BubbleTick | null {
  if (!fromMe || !status) return null;
  switch (status) {
    case "PENDING":
    case "SENDING":
    case "UNCERTAIN":
      return "pending";
    case "SERVER_ACK":
      return "sent";
    case "DELIVERY_ACK":
      return "delivered";
    case "READ":
      return "read";
    case "PLAYED":
      return "played";
    case "FAILED":
      return "failed";
    default:
      return null;
  }
}

const AUTHOR_TONES = [
  "chat.author.1",
  "chat.author.2",
  "chat.author.3",
  "chat.author.4",
] as const;

/** The color of an author's name in a group: the same name, the same color. */
export function authorToneOf(name: string): (typeof AUTHOR_TONES)[number] {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return AUTHOR_TONES[Math.abs(hash) % AUTHOR_TONES.length];
}

/** The picture's width inside its 240px bubble (a 4px frame each side). */
const MEDIA_BOX_W = 232;
/** A picture with no size known keeps the prototype's tile. */
const MEDIA_FALLBACK_H = 150;
/** A very wide picture is cropped to this height at least, a very tall one
 *  to this at most, so one message never fills the screen. */
const MEDIA_MIN_H = 120;
const MEDIA_MAX_H = 320;

/**
 * The shape of a picture's box (width / height), known before the file
 * loads: from the size the channel told, kept between a strip and a tall
 * box, else the prototype's tile. The list measures the line once and it
 * never jumps when the picture arrives.
 */
export function mediaAspectRatio(
  media: Pick<StoredMedia, "width" | "height"> | undefined,
): number {
  const width = media?.width;
  const height = media?.height;
  const isKnown =
    width !== undefined &&
    height !== undefined &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0;
  const boxHeight = isKnown
    ? Math.min(
        MEDIA_MAX_H,
        Math.max(MEDIA_MIN_H, (MEDIA_BOX_W * height) / width),
      )
    : MEDIA_FALLBACK_H;
  return Math.round((MEDIA_BOX_W / boxHeight) * 10_000) / 10_000;
}

/** Seconds as "m:ss". */
export function formatDuration(seconds: number | undefined): string | null {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0)
    return null;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Bytes as "1,2 MB", in the reader's language. */
export function formatBytes(
  bytes: number | undefined,
  locale: string,
): string | null {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return null;
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${value.toLocaleString(locale, { maximumFractionDigits: digits })} ${units[unit]}`;
}

/** Only an `http(s)` link is ever opened: anything else in a message is data. */
export function safeHref(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

/** A file's address as the caller gave it (`mediaSrc`, `previewSrc`): a path
 *  of the app (`/api/media/…`), an `http(s)` URL or a `blob:` of the page.
 *  Anything else (`javascript:`, `data:`) never reaches a `src` or an `href`. */
export function safeMediaSrc(url: string | undefined): string | undefined {
  if (!url) return undefined;
  if (/^\/(?![/\\])/.test(url)) return url;
  try {
    const parsed = new URL(url);
    return ["https:", "http:", "blob:"].includes(parsed.protocol)
      ? parsed.href
      : undefined;
  } catch {
    return undefined;
  }
}

/** The numbers of a vCard (`TEL;type=CELL;waid=5511…:+55 11 …`), in order.
 *  Folded lines are joined first (RFC 6350 §3.2). */
export function phonesOfVcard(vcard: string | undefined): string[] {
  if (!vcard) return [];
  const lines = vcard.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const phones: string[] = [];
  for (const line of lines) {
    const match = /^(?:[\w-]+\.)?TEL(?:;[^:]*)?:(.+)$/i.exec(line.trim());
    const value = match?.[1]?.replace(/^tel:/i, "").trim();
    if (value) phones.push(value);
  }
  return phones;
}
