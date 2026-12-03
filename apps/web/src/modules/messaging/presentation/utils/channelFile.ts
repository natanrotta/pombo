import {
  CHANNEL_MEDIA,
  MEDIA_KINDS,
  fileKindOfSend,
  type DeviceType,
  type MediaKind,
  type MediaRule,
} from "@pingo/shared-types";
import {
  MIME_BY_EXTENSION,
  acceptOfTypes,
  mimeTypeOf,
} from "@/shared/utils/fileType";
import type { SandboxSendType } from "@/modules/messaging/domain/entities/Message";

/** The files a send of this type takes on this channel; null when it takes
 *  none. A GIF is an image on Instagram and a video elsewhere. */
export function mediaRuleOf(
  type: SandboxSendType,
  channel: DeviceType,
): MediaRule | null {
  const kind = fileKindOfSend(type, channel);
  return (kind && CHANNEL_MEDIA[channel][kind]) ?? null;
}

export type CheckedFile =
  | { mimeType: string; problem?: never }
  | { problem: "type" | "empty" }
  | { problem: "size"; maxBytes: number };

/** Whether the channel sends this file as this type, before it is uploaded:
 *  its type, and its size. */
export function checkChannelFile(
  file: Pick<File, "name" | "type" | "size">,
  type: SandboxSendType,
  channel: DeviceType,
): CheckedFile {
  const rule = mediaRuleOf(type, channel);
  const mimeType = mimeTypeOf(file);
  if (!rule || !rule.mimeTypes.includes(mimeType)) return { problem: "type" };
  if (file.size === 0) return { problem: "empty" };
  if (file.size > rule.maxBytes) {
    return { problem: "size", maxBytes: rule.maxBytes };
  }
  return { mimeType };
}

/** What a file is sent as on this channel when nobody chose a type (the
 *  composer of a conversation): the first kind the channel takes it as, an
 *  image before a sticker. `null` when it takes it as none. */
export function sendTypeOfFile(
  file: Pick<File, "name" | "type">,
  channel: DeviceType,
): MediaKind | null {
  const mimeType = mimeTypeOf(file);
  return (
    MEDIA_KINDS.find((kind) =>
      CHANNEL_MEDIA[channel][kind]?.mimeTypes.includes(mimeType),
    ) ?? null
  );
}

/** The `accept` of a file picker of any file the channel sends. */
export const acceptOfChannel = (channel: DeviceType): string =>
  acceptOfTypes(
    Object.values(CHANNEL_MEDIA[channel]).flatMap((rule) => rule.mimeTypes),
  );

/** The `accept` of the file picker of this type. */
export const acceptOfSend = (
  type: SandboxSendType,
  channel: DeviceType,
): string => acceptOfTypes(mediaRuleOf(type, channel)?.mimeTypes ?? []);

const KB = 1024;
const MB = 1024 * KB;

/** A limit as people say it: `5 MB`, `500 KB`. */
export const formatLimit = (bytes: number): string =>
  bytes >= MB ? `${Math.round(bytes / MB)} MB` : `${Math.round(bytes / KB)} KB`;

/** What a type is called by its extension: `JPG`, `MP3`, `DOCX`. */
function formatOf(mimeType: string): string {
  const extension = Object.keys(MIME_BY_EXTENSION).find(
    (candidate) => MIME_BY_EXTENSION[candidate] === mimeType,
  );
  const name = extension ?? mimeType.split("/")[1].replace(/^x-/, "");
  return name.toUpperCase();
}

/** The formats and the size of the files of a type: `JPG, PNG · 5 MB`. */
export function fileLimitsOf(
  type: SandboxSendType,
  channel: DeviceType,
): { formats: string; max: string } | null {
  const rule = mediaRuleOf(type, channel);
  if (!rule) return null;
  const formats = [...new Set(rule.mimeTypes.map(formatOf))].join(", ");
  return { formats, max: formatLimit(rule.maxBytes) };
}
