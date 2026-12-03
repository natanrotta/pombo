const has = (record: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

/** What browsers call some of the types that the channels accept. */
export const MIME_ALIASES: Readonly<Record<string, string>> = {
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
export const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  aac: "audio/aac",
  amr: "audio/amr",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  mp4: "video/mp4",
  "3gp": "video/3gpp",
  mov: "video/quicktime",
  webm: "video/webm",
  avi: "video/x-msvideo",
  txt: "text/plain",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** The type of a chosen file, in the name the channels know; empty when
 *  there is none. */
export function mimeTypeOf({
  type,
  name,
}: Pick<File, "type" | "name">): string {
  const base = type.split(";")[0].trim().toLowerCase();
  if (base && base !== "application/octet-stream") {
    return has(MIME_ALIASES, base) ? MIME_ALIASES[base] : base;
  }
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? "";
  return has(MIME_BY_EXTENSION, extension) ? MIME_BY_EXTENSION[extension] : "";
}

/** The `accept` of a file picker for these types. With the aliases and the
 *  extensions too, because it hides a file whose type the computer does not
 *  know. */
export function acceptOfTypes(mimeTypes: readonly string[]): string {
  const accepted = new Set(mimeTypes);
  const aliases = Object.keys(MIME_ALIASES).filter((alias) =>
    accepted.has(MIME_ALIASES[alias]),
  );
  const extensions = Object.keys(MIME_BY_EXTENSION)
    .filter((extension) => accepted.has(MIME_BY_EXTENSION[extension]))
    .map((extension) => `.${extension}`);
  return [...accepted, ...aliases, ...extensions].join(",");
}

const MB = 1024 * 1024;

/** `1.5 MB`, `20 KB`. */
export function formatFileSize(bytes: number): string {
  return bytes >= MB
    ? `${(bytes / MB).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
