/** A file sent through `POST /media` (`media_upload`). */
export interface MediaUpload {
  id: string;
  accountId: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  fileName: string | null;
  createdAt: Date;
}

export interface IMediaUploadsRepository {
  // ── Tenant-scoped (request-driven, R1) ──────────────────────────────────
  create(
    upload: Omit<MediaUpload, "createdAt">,
    now: Date,
  ): Promise<MediaUpload>;
  find(accountId: string, uploadId: string): Promise<MediaUpload | null>;
  /** How many the account uploaded since `since`, and their bytes. */
  usage(
    accountId: string,
    since: Date,
  ): Promise<{ count: number; bytes: number }>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  findInternal(uploadId: string): Promise<MediaUpload | null>;
  /** Deletes, in batches, the uploads created before `before`; the trigger
   *  records their files for deletion. Returns how many went. */
  purgeInternal(before: Date): Promise<number>;
}
