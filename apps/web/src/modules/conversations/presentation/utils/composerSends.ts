import type { DeviceType, MediaKind } from "@pingo/shared-types";
import {
  previewOf,
  type ChannelMessageRequest,
  type PreviewContent,
  type UploadedMedia,
} from "@/modules/messaging";

/** What the composer sends: a text, a file, or both. */
export interface ComposerContent {
  /** Trimmed; empty for none. */
  text: string;
  media: UploadedMedia | null;
  /** The chosen file in this browser, for the bubble. */
  localSrc: string | null;
}

/** One message of a send, with its bubble until the chat has it. */
export interface ComposerSend {
  message: ChannelMessageRequest;
  preview: PreviewContent;
  localSrc: string | null;
}

/** The kinds whose text goes under the file, as its caption. */
const CAPTIONED = new Set<MediaKind>(["image", "video", "document"]);

function fileMessage(
  media: UploadedMedia,
  caption: string | undefined,
): ChannelMessageRequest {
  const ref = { id: media.id };
  switch (media.kind) {
    case "image":
    case "video":
      return { type: media.kind, media: ref, caption };
    case "document":
      return {
        type: "document",
        media: ref,
        fileName: media.fileName ?? undefined,
        caption,
      };
    case "audio":
    case "sticker":
      return { type: media.kind, media: ref };
  }
}

/**
 * The messages of what was written, in order. A file goes as what it is (an
 * image as an image); the text is its caption when the channel takes one for
 * that kind, and a message of its own after it otherwise (an audio, a
 * sticker, anything on Instagram, which has no captions).
 */
export function composerSends(
  { text, media, localSrc }: ComposerContent,
  channel: DeviceType,
): ComposerSend[] {
  const textSend = (): ComposerSend => {
    const message: ChannelMessageRequest = { type: "text", text };
    return {
      message,
      preview: previewOf(message, channel, null),
      localSrc: null,
    };
  };
  if (!media) return text ? [textSend()] : [];

  const isCaptioned = channel !== "INSTAGRAM" && CAPTIONED.has(media.kind);
  const message = fileMessage(media, isCaptioned && text ? text : undefined);
  const file: ComposerSend = {
    message,
    preview: previewOf(message, channel, {
      mimeType: media.mimeType,
      fileName: media.fileName,
      sizeBytes: media.sizeBytes,
    }),
    localSrc,
  };
  return isCaptioned || !text ? [file] : [file, textSend()];
}
