import {
  OFFICIAL_MEDIA,
  type OfficialMediaSource,
  type OfficialMediaType,
  type OfficialMessageContent,
  type StoredContent,
  type StoredInteractive,
  type StoredMessageType,
} from "@pingo/shared-types";

type MetaMedia = { id: string } | { link: string };

interface MetaInteractiveFrame {
  header?: { type: "text"; text: string };
  body: { text: string };
  footer?: { text: string };
}

/** Buttons, a list or a link button, as Meta wants them. */
export type MetaInteractive = MetaInteractiveFrame &
  (
    | {
        type: "button";
        action: {
          buttons: { type: "reply"; reply: { id: string; title: string } }[];
        };
      }
    | {
        type: "list";
        action: {
          button: string;
          sections: {
            title: string;
            rows: { id: string; title: string; description?: string }[];
          }[];
        };
      }
    | {
        type: "cta_url";
        action: {
          name: "cta_url";
          parameters: { display_text: string; url: string };
        };
      }
  );

export interface MetaContactCard {
  name: { formatted_name: string; first_name: string };
  phones?: { phone: string; wa_id: string; type: "CELL" }[];
}

/** A message as Meta wants it, without who it goes to: that can still change
 *  while it waits. It is also what is kept as the raw message. */
export interface OfficialOutgoing {
  type:
    | "text"
    | "image"
    | "audio"
    | "video"
    | "document"
    | "sticker"
    | "location"
    | "contacts"
    | "interactive"
    | "reaction"
    | "template";
  text?: { body: string; preview_url: boolean };
  image?: MetaMedia & { caption?: string };
  audio?: MetaMedia;
  video?: MetaMedia & { caption?: string };
  document?: MetaMedia & { caption?: string; filename: string };
  sticker?: MetaMedia;
  location?: {
    latitude: number;
    longitude: number;
    name?: string;
    address?: string;
  };
  contacts?: MetaContactCard[];
  interactive?: MetaInteractive;
  /** `emoji: ""` takes it back. */
  reaction?: { message_id: string; emoji: string };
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

/**
 * Every account uses the same Meta app, and Meta's ids of the files uploaded
 * to it are just numbers: the id that an upload answers with (`mediaId`) is
 * Meta's id and a signature of it for the device that uploaded it,
 * `<id>.<signature>`, so no device sends the file of another one.
 */
export const OFFICIAL_MEDIA_REF = /^(\d{1,40})\.([0-9a-f]{64})$/;

/** What is signed. `sign` is a keyed hash (`IContentCipher.fingerprint`). */
export const officialMediaRef = (
  sign: (value: string) => string,
  deviceId: string,
  metaMediaId: string,
): string =>
  `${metaMediaId}.${sign(`official-media:${deviceId}:${metaMediaId}`)}`;

/** Meta's id of a `mediaId` of ours; null when the device did not upload it. */
export const metaMediaIdOf = (
  sign: (value: string) => string,
  deviceId: string,
  mediaId: string,
): string | null => {
  const id = OFFICIAL_MEDIA_REF.exec(mediaId)?.[1];
  return id !== undefined && officialMediaRef(sign, deviceId, id) === mediaId
    ? id
    : null;
};

/** Meta gets its own id, without our signature. */
export const toMetaMedia = (media: OfficialMediaSource): MetaMedia =>
  media.mediaId === undefined
    ? { link: media.url }
    : { id: media.mediaId.split(".")[0]! };

/** Everything but a template and a reaction, which need to be looked up
 *  first. */
export type PlainContent = Exclude<
  OfficialMessageContent,
  { type: "template" | "reaction" }
>;

type InteractiveContent = Extract<
  PlainContent,
  { type: "buttons" | "list" | "cta_url" }
>;

const withCaption = (caption: string | undefined) =>
  caption ? { caption } : {};

/** Only what was given: Meta refuses an empty header or footer. */
function frameOf({
  text,
  header,
  footer,
}: InteractiveContent): MetaInteractiveFrame {
  return {
    ...(header && { header: { type: "text" as const, text: header } }),
    body: { text },
    ...(footer && { footer: { text: footer } }),
  };
}

function toInteractive(message: InteractiveContent): MetaInteractive {
  switch (message.type) {
    case "buttons":
      return {
        type: "button",
        ...frameOf(message),
        action: {
          buttons: message.buttons.map(({ id, title }) => ({
            type: "reply" as const,
            reply: { id, title },
          })),
        },
      };
    case "list":
      return {
        type: "list",
        ...frameOf(message),
        action: {
          button: message.buttonText,
          sections: message.sections.map((section) => ({
            title: section.title,
            rows: section.rows.map(({ id, title, description }) => ({
              id,
              title,
              ...(description && { description }),
            })),
          })),
        },
      };
    case "cta_url":
      return {
        type: "cta_url",
        ...frameOf(message),
        action: {
          name: "cta_url",
          parameters: { display_text: message.buttonText, url: message.url },
        },
      };
  }
}

/** As the QR code number writes a card (`N:;name;;;`, `TEL;waid=`): the
 *  WhatsApp id makes the card show "Message" instead of "Invite". */
const toContactCard = ({
  name,
  phones = [],
}: Extract<
  PlainContent,
  { type: "contacts" }
>["contacts"][number]): MetaContactCard => ({
  name: { formatted_name: name, first_name: name },
  ...(phones.length > 0 && {
    phones: phones.map((phone) => ({
      phone: `+${phone}`,
      wa_id: phone,
      type: "CELL" as const,
    })),
  }),
});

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
          ...withCaption(message.caption),
        },
      };
    case "audio":
      return { type: "audio", audio: toMetaMedia(message.media) };
    case "video":
      return {
        type: "video",
        video: {
          ...toMetaMedia(message.media),
          ...withCaption(message.caption),
        },
      };
    case "sticker":
      return { type: "sticker", sticker: toMetaMedia(message.media) };
    case "document":
      return {
        type: "document",
        document: {
          ...toMetaMedia(message.media),
          filename: message.fileName,
          ...withCaption(message.caption),
        },
      };
    case "location": {
      const { latitude, longitude, name, address } = message.location;
      return {
        type: "location",
        location: {
          latitude,
          longitude,
          ...(name && { name }),
          ...(address && { address }),
        },
      };
    }
    case "contacts":
      return {
        type: "contacts",
        contacts: message.contacts.map(toContactCard),
      };
    case "buttons":
    case "list":
    case "cta_url":
      return { type: "interactive", interactive: toInteractive(message) };
  }
}

/** A reaction to a message of the person, by Meta's id of it. */
export const toReactionOutgoing = (
  waMessageId: string,
  emoji: string,
): OfficialOutgoing => ({
  type: "reaction",
  reaction: { message_id: waMessageId, emoji },
});

function toStoredInteractive(message: InteractiveContent): StoredInteractive {
  const frame = {
    ...(message.header && { header: message.header }),
    ...(message.footer && { footer: message.footer }),
  };
  switch (message.type) {
    case "buttons":
      return {
        kind: "buttons",
        ...frame,
        buttons: message.buttons.map(({ id, title }) => ({ id, title })),
      };
    case "list":
      return {
        kind: "list",
        ...frame,
        list: {
          button: message.buttonText,
          sections: message.sections.map((section) => ({
            title: section.title,
            rows: section.rows.map(({ id, title, description }) => ({
              id,
              title,
              ...(description && { description }),
            })),
          })),
        },
      };
    case "cta_url":
      return {
        kind: "cta_url",
        ...frame,
        buttons: [{ title: message.buttonText, url: message.url }],
      };
  }
}

/** The same message, as the chat shows it: as one received of that type. */
export function toStoredContent(message: PlainContent): StoredContent {
  const caption = (text: string | undefined) => (text ? { text } : {});
  switch (message.type) {
    case "text":
      return { text: message.text };
    case "image":
    case "video":
      return { media: {}, ...caption(message.caption) };
    case "audio":
    case "sticker":
      return { media: {} };
    case "document":
      return {
        media: { fileName: message.fileName },
        ...caption(message.caption),
      };
    case "location": {
      const { latitude, longitude, name, address } = message.location;
      return {
        location: {
          latitude,
          longitude,
          ...(name && { name }),
          ...(address && { address }),
        },
      };
    }
    case "contacts":
      return {
        contacts: message.contacts.map(({ name, phones = [] }) => ({
          name,
          ...(phones.length > 0 && { phones }),
        })),
      };
    case "buttons":
    case "list":
    case "cta_url":
      return { text: message.text, interactive: toStoredInteractive(message) };
  }
}

/** The type the chat stores it as. */
export const storedTypeOf = (
  type: OfficialOutgoing["type"],
): StoredMessageType => (type === "contacts" ? "contact" : type);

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
