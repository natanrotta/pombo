import {
  OFFICIAL_MEDIA,
  type OfficialMediaSource,
  type OfficialMediaType,
  type OfficialMessageContent,
  type StoredContent,
} from "@pingo/shared-types";

type MetaMedia = { id: string } | { link: string };

/** A message as Meta wants it, without who it goes to: that can still change
 *  while it waits. It is also what is kept as the raw message. */
export interface OfficialOutgoing {
  type: "text" | "image" | "audio" | "document" | "template";
  text?: { body: string; preview_url: boolean };
  image?: MetaMedia & { caption?: string };
  audio?: MetaMedia;
  document?: MetaMedia & { caption?: string; filename: string };
  template?: {
    name: string;
    language: { code: string };
    components: MetaTemplateComponent[];
  };
  context?: { message_id: string };
}

export interface MetaTemplateComponent {
  type: "header" | "body" | "button";
  sub_type?: "url";
  index?: string;
  parameters: Record<string, unknown>[];
}

export const toMetaMedia = (media: OfficialMediaSource): MetaMedia =>
  media.mediaId === undefined ? { link: media.url } : { id: media.mediaId };

type PlainContent = Exclude<OfficialMessageContent, { type: "template" }>;

/** Everything but a template, which needs to be looked up first. */
export function toOutgoing(message: PlainContent): OfficialOutgoing {
  switch (message.type) {
    case "text":
      return {
        type: "text",
        text: { body: message.text, preview_url: true },
      };
    case "image":
      return {
        type: "image",
        image: {
          ...toMetaMedia(message.media),
          ...(message.caption ? { caption: message.caption } : {}),
        },
      };
    case "audio":
      return { type: "audio", audio: toMetaMedia(message.media) };
    case "document":
      return {
        type: "document",
        document: {
          ...toMetaMedia(message.media),
          filename: message.fileName,
          ...(message.caption ? { caption: message.caption } : {}),
        },
      };
  }
}

/** The same message, as the chat shows it. */
export function toStoredContent(message: PlainContent): StoredContent {
  switch (message.type) {
    case "text":
      return { text: message.text };
    case "image":
      return { media: {}, ...(message.caption && { text: message.caption }) };
    case "audio":
      return { media: {} };
    case "document":
      return {
        media: { fileName: message.fileName },
        ...(message.caption && { text: message.caption }),
      };
  }
}

/** Meta's id of the file of a message, sent or received. Null when it has none,
 *  or when it was sent from a URL. */
export function mediaIdOf(raw: unknown): string | null {
  const message = raw as (Record<string, unknown> & { type?: string }) | null;
  const media = message?.type
    ? (message[message.type] as { id?: unknown } | undefined)
    : undefined;
  // It becomes part of a URL.
  return typeof media?.id === "string" && /^\d{1,40}$/.test(media.id)
    ? media.id
    : null;
}

/** By the type of the file, whatever its parameters (`; codecs=opus`). */
export function mediaTypeOf(contentType: string): {
  type: OfficialMediaType;
  mimeType: string;
} | null {
  const mimeType = contentType.split(";")[0]!.trim().toLowerCase();
  for (const type of Object.keys(OFFICIAL_MEDIA) as OfficialMediaType[]) {
    const accepted: readonly string[] = OFFICIAL_MEDIA[type].mimeTypes;
    if (accepted.includes(mimeType)) return { type, mimeType };
  }
  return null;
}
