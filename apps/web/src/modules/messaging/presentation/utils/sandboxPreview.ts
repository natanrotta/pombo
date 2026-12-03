import type {
  DeviceType,
  StoredContent,
  StoredMessageType,
} from "@pingo/shared-types";
import { fillText, type FilledTemplate } from "@/modules/templates";
import type { ChannelMessageRequest } from "@/modules/messaging/domain/entities/Message";

/** What a send looks like on the person's phone, as a stored message. */
export interface PreviewContent {
  type: StoredMessageType;
  content: StoredContent;
}

/** What the API stores Instagram's heart as. */
const HEART = "❤️";

/** The file of a send, as the bubble describes it. */
export interface PreviewFile {
  mimeType: string;
  fileName: string | null;
  sizeBytes: number;
}

function mediaOf(file: PreviewFile | null, extra: { gif?: boolean } = {}) {
  return {
    ...(file && {
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      ...(file.fileName && { fileName: file.fileName }),
    }),
    ...extra,
  };
}

const withText = (text: string | undefined) => (text ? { text } : {});

/** The bubble of a send of any channel, before the chat has it. */
export function previewOf(
  message: ChannelMessageRequest,
  channel: DeviceType,
  file: PreviewFile | null,
): PreviewContent {
  switch (message.type) {
    case "text":
      return { type: "text", content: { text: message.text } };
    case "image":
    case "video":
      return {
        type: message.type,
        content: { media: mediaOf(file), ...withText(message.caption) },
      };
    case "gif":
      // There is no GIF: WhatsApp sends a video, Instagram an image.
      return {
        type: channel === "INSTAGRAM" ? "image" : "video",
        content: {
          media: mediaOf(file, { gif: true }),
          ...withText(message.caption),
        },
      };
    case "audio":
    case "sticker":
      return { type: message.type, content: { media: mediaOf(file) } };
    case "document":
      return {
        type: "document",
        content: {
          media: mediaOf(
            file && { ...file, fileName: message.fileName ?? file.fileName },
          ),
          ...withText(message.caption),
        },
      };
    case "location":
      return {
        type: "location",
        content: {
          location: {
            latitude: message.location.latitude,
            longitude: message.location.longitude,
            ...(message.location.name && { name: message.location.name }),
            ...(message.location.address && {
              address: message.location.address,
            }),
          },
        },
      };
    case "contacts":
      return {
        type: "contact",
        content: {
          contacts: message.contacts.map(({ name, phones }) => ({
            name,
            phones,
          })),
        },
      };
    case "buttons":
      return {
        type: "interactive",
        content: {
          text: message.text,
          interactive: {
            kind: channel === "INSTAGRAM" ? "quick_replies" : "buttons",
            ...(message.header && { header: message.header }),
            ...(message.footer && { footer: message.footer }),
            buttons: message.buttons,
          },
        },
      };
    case "list":
      return {
        type: "interactive",
        content: {
          text: message.text,
          interactive: {
            kind: "list",
            ...(message.header && { header: message.header }),
            ...(message.footer && { footer: message.footer }),
            list: { button: message.buttonText, sections: message.sections },
          },
        },
      };
    case "cta_url":
      return {
        type: "interactive",
        content: {
          text: message.text,
          interactive: {
            kind: "cta_url",
            ...(message.header && { header: message.header }),
            ...(message.footer && { footer: message.footer }),
            buttons: [{ title: message.buttonText, url: message.url }],
          },
        },
      };
    case "heart":
      return { type: "text", content: { text: HEART } };
    case "template":
      // Filled in by `templatePreviewOf`, which has the template.
      return { type: "template", content: {} };
  }
}

/** The bubble of a template, filled in. */
export function templatePreviewOf({
  template,
  variables,
  headerMedia,
}: FilledTemplate): PreviewContent {
  return {
    type: "template",
    content: {
      text: fillText(template.body, "body", variables),
      ...(headerMedia && {
        media: mediaOf({
          mimeType: headerMedia.mimeType,
          fileName: headerMedia.fileName,
          sizeBytes: headerMedia.sizeBytes,
        }),
      }),
      template: {
        name: template.name,
        ...(template.header && {
          header: fillText(template.header, "header", variables),
        }),
        ...(template.footer && { footer: template.footer }),
        ...(template.buttons.length > 0 && { buttons: template.buttons }),
      },
    },
  };
}
