const HOUR_MS = 60 * 60 * 1000;

/** An upload can be sent for this long after it arrives. */
export const UPLOAD_USABLE_HOURS = 24;
/**
 * It is kept this long, then deleted by the nightly `mediaUploads` task: a send
 * accepted at its last usable hour may wait in a queue (`OUTBOX_TTL_HOURS`)
 * before its message copies the file.
 */
export const UPLOAD_KEPT_HOURS = 72;

/** What an account may upload in 24 h. The files stay up to 72 h, so it
 *  holds at most three times this in the storage. */
export const UPLOADS_PER_DAY = 1000;
export const UPLOAD_BYTES_PER_DAY = 10 * 1024 * 1024 * 1024;

/** Uploads created from this count in the day's quota. */
export const uploadQuotaSince = (now: Date): Date =>
  new Date(now.getTime() - 24 * HOUR_MS);

/** Built from the account and our own id only, never from what the client
 *  named the file. */
export const uploadKey = (accountId: string, uploadId: string): string =>
  `uploads/${accountId}/${uploadId}`;

export const uploadUsableUntil = (createdAt: Date): Date =>
  new Date(createdAt.getTime() + UPLOAD_USABLE_HOURS * HOUR_MS);

export const isUploadUsable = (createdAt: Date, now: Date): boolean =>
  now.getTime() < uploadUsableUntil(createdAt).getTime();

/** Uploads created before this are deleted. */
export const uploadsExpiredBefore = (now: Date): Date =>
  new Date(now.getTime() - UPLOAD_KEPT_HOURS * HOUR_MS);
