import type { OfficialMedia, OfficialMessageContent } from "@/modules/official";
import { toTemplateContent, type FilledTemplate } from "@/modules/templates";

/** What can be answered in an official chat. */
export type ReplyContent =
  | { type: "text"; text: string }
  | {
      type: "media";
      media: OfficialMedia;
      /** An audio has none. */
      caption?: string;
    }
  | { type: "template"; filled: FilledTemplate };

export function toOfficialContent(
  content: ReplyContent,
): OfficialMessageContent {
  switch (content.type) {
    case "text":
      return content;
    case "template":
      return toTemplateContent(content.filled);
    case "media": {
      const { type, mediaId, fileName } = content.media;
      const media = { mediaId };
      const caption = content.caption ? { caption: content.caption } : {};
      switch (type) {
        case "image":
          return { type, media, ...caption };
        case "audio":
          return { type, media };
        case "document":
          return { type, media, fileName, ...caption };
      }
    }
  }
}
