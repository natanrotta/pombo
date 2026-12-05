const HOUR_MS = 60 * 60 * 1000;

/** An upload can be sent for this long after it arrives. */
export const UPLOAD_USABLE_HOURS = 24;
// Nothing here deletes an upload: the bucket's own lifecycle rule on
// `uploads/` does, days later (infra/README.md, "Media in S3"). Each message
// sent with it has its own copy from the moment it is accepted, so nothing
// reads the upload after that.

/** How many files an account may upload in 24 h. */
export const UPLOADS_PER_DAY = 1000;

/** What `POST /media` gives an upload as its id. */
const UPLOAD_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a client's `media.id` can name an upload at all: anything else
 *  never reaches a path of the storage. */
export const isUploadId = (id: string): boolean => UPLOAD_ID.test(id);

/** Built from the account and our own id only, never from what the client
 *  named the file. The account in the path is what makes an upload its own:
 *  a send only ever looks under the folder of the account that asks. */
export const uploadKey = (accountId: string, uploadId: string): string =>
  `uploads/${accountId}/${uploadId}`;

export const uploadUsableUntil = (createdAt: Date): Date =>
  new Date(createdAt.getTime() + UPLOAD_USABLE_HOURS * HOUR_MS);

export const isUploadUsable = (createdAt: Date, now: Date): boolean =>
  now.getTime() < uploadUsableUntil(createdAt).getTime();
