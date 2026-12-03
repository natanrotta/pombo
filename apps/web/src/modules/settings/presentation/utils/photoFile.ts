import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
} from "@pingo/shared-types";

/** What the file picker offers. */
export const PHOTO_ACCEPT = ALLOWED_IMAGE_MIME_TYPES.join(",");

/** The i18n key (`settings`) saying why `file` cannot be a profile photo, or
 *  null when it can. The API's rules, so a bad file never leaves the browser. */
export function photoFileProblem(file: File): string | null {
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    return "profile.photo.invalidType";
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) return "profile.photo.tooLarge";
  return null;
}
