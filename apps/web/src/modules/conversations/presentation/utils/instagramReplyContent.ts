import type { InstagramMessageContent } from "@pingo/shared-types";
import type { InstagramMedia } from "@/modules/instagram";

/** What can be answered in an Instagram chat: a text or one image. */
export type InstagramReplyContent =
  | { type: "text"; text: string }
  | { type: "image"; media: InstagramMedia; fileName: string };

export function toInstagramContent(
  content: InstagramReplyContent,
): InstagramMessageContent {
  return content.type === "text"
    ? content
    : { type: "image", media: { mediaId: content.media.mediaId } };
}
