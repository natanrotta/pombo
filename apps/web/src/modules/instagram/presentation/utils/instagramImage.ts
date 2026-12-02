import { INSTAGRAM_IMAGE } from "@pingo/shared-types";

/** What browsers call the types that Instagram accepts, and the extensions of
 *  a file whose type the computer does not know. */
const SAME_TYPE: Record<string, string> = { "image/jpg": "image/jpeg" };
const TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

const MB = 1024 * 1024;

export const INSTAGRAM_IMAGE_MAX_MB = INSTAGRAM_IMAGE.maxBytes / MB;

/** The `accept` of the file picker. With the extensions too, because it hides
 *  a file whose type the computer does not know. */
export const INSTAGRAM_IMAGE_ACCEPT = [
  ...INSTAGRAM_IMAGE.mimeTypes,
  ...Object.keys(SAME_TYPE),
  ...Object.keys(TYPE_BY_EXTENSION).map((extension) => `.${extension}`),
].join(",");

function mimeTypeOf({ type, name }: Pick<File, "type" | "name">): string {
  const base = type.split(";")[0].trim().toLowerCase();
  if (base && base !== "application/octet-stream") {
    return SAME_TYPE[base] ?? base;
  }
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? "";
  return TYPE_BY_EXTENSION[extension] ?? "";
}

export type CheckedImage =
  | { mimeType: string; problem?: never }
  | { problem: "type" | "empty" | "size" };

/** Says what a chosen image is sent as, or why it cannot be sent. */
export function checkInstagramImage(
  file: Pick<File, "name" | "type" | "size">,
): CheckedImage {
  const mimeType = mimeTypeOf(file);
  if (!(INSTAGRAM_IMAGE.mimeTypes as readonly string[]).includes(mimeType)) {
    return { problem: "type" };
  }
  if (file.size === 0) return { problem: "empty" };
  if (file.size > INSTAGRAM_IMAGE.maxBytes) return { problem: "size" };
  return { mimeType };
}
