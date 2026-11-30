import { OFFICIAL_MEDIA, type OfficialMediaType } from "@pingo/shared-types";

/** What browsers call some of the types that Meta accepts. */
const SAME_TYPE: Record<string, string> = {
  "audio/mp3": "audio/mpeg",
  "audio/m4a": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/x-aac": "audio/aac",
  "audio/vnd.dlna.adts": "audio/aac",
  "audio/opus": "audio/ogg",
  "image/jpg": "image/jpeg",
};

/** For a file whose type the computer does not know: the browser leaves it
 *  empty, or says that it is just bytes. */
const TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  aac: "audio/aac",
  amr: "audio/amr",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  txt: "text/plain",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** The type that Meta knows; empty when there is none. */
function mimeTypeOf({ type, name }: Pick<File, "type" | "name">): string {
  const base = type.split(";")[0].trim().toLowerCase();
  if (base && base !== "application/octet-stream") {
    return SAME_TYPE[base] ?? base;
  }
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? "";
  return TYPE_BY_EXTENSION[extension] ?? "";
}

const MB = 1024 * 1024;

const isAccepted = (type: OfficialMediaType, mimeType: string): boolean =>
  (OFFICIAL_MEDIA[type].mimeTypes as readonly string[]).includes(mimeType);

export type CheckedFile =
  | { type: OfficialMediaType; mimeType: string; problem?: never }
  | { problem: "type" }
  | { problem: "empty" }
  | { problem: "size"; type: OfficialMediaType };

/** Says what a chosen file is sent as, or why it cannot be sent. */
export function checkFile(
  file: Pick<File, "name" | "type" | "size">,
  allowed: readonly OfficialMediaType[],
): CheckedFile {
  const mimeType = mimeTypeOf(file);
  const type = allowed.find((candidate) => isAccepted(candidate, mimeType));
  if (!type) return { problem: "type" };
  if (file.size === 0) return { problem: "empty" };
  if (file.size > OFFICIAL_MEDIA[type].maxBytes) {
    return { problem: "size", type };
  }
  return { type, mimeType };
}

/** The `accept` of the file picker. With the extensions too, because it hides a
 *  file whose type the computer does not know. */
export function acceptOf(allowed: readonly OfficialMediaType[]): string {
  const accepted = allowed.flatMap((type) => [
    ...OFFICIAL_MEDIA[type].mimeTypes,
  ]);
  const aliases = Object.keys(SAME_TYPE).filter((alias) =>
    allowed.some((type) => isAccepted(type, SAME_TYPE[alias])),
  );
  const extensions = Object.keys(TYPE_BY_EXTENSION)
    .filter((extension) =>
      allowed.some((type) => isAccepted(type, TYPE_BY_EXTENSION[extension])),
    )
    .map((extension) => `.${extension}`);
  return [...accepted, ...aliases, ...extensions].join(",");
}

export const maxMegabytes = (type: OfficialMediaType): number =>
  OFFICIAL_MEDIA[type].maxBytes / MB;

/** `1.5 MB`, `20 KB`. */
export function formatFileSize(bytes: number): string {
  return bytes >= MB
    ? `${(bytes / MB).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
