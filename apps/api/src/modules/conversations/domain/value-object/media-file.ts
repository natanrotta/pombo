/** Kept up to this size. A larger file stays in its channel (NOT_STORED). */
export const MAX_STORED_MEDIA_BYTES = 100 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
/** A link to a stored file lives this long: enough to open it, too short to
 *  pass it around. */
export const MEDIA_LINK_SECONDS = 300;

/** The types a browser shows without running anything. Any other one is only
 *  ever downloaded, whatever the sender declared. */
const INLINE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/3gpp",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/amr",
  "audio/opus",
]);

/** Without its parameters (`audio/ogg; codecs=opus` is `audio/ogg`), in lower
 *  case. */
export const baseMimeType = (mimeType: string | null | undefined): string =>
  (mimeType ?? "").split(";")[0]!.trim().toLowerCase();

export const isInlineType = (mimeType: string | null | undefined): boolean =>
  INLINE_TYPES.has(baseMimeType(mimeType));

/** Where a file lives in the storage: by account and device, so deleting
 *  everything of one is a prefix. */
export const mediaKey = (
  accountId: string,
  deviceId: string,
  mediaId: string,
): string => `media/${accountId}/${deviceId}/${mediaId}`;

export const avatarKey = (
  accountId: string,
  deviceId: string,
  chatId: string,
  version: string,
): string => `avatars/${accountId}/${deviceId}/${chatId}/${version}`;
