import type { Readable } from "node:stream";
import type { ExternalDependencyHealth } from "./health.interface";

export interface UploadResult {
  url: string;
  key: string;
}

/** How the browser treats the file of a signed URL. */
export interface SignedUrlOptions {
  /** `attachment` makes it a download, so an untrusted type never renders. */
  disposition?: "inline" | "attachment";
  /** The name it is saved with. */
  fileName?: string;
  /** The type it is served as, whatever the stored one says. */
  contentType?: string;
}

/** What the storage knows about a file. */
export interface StoredFileInfo {
  /** As it was uploaded with. */
  mimeType: string;
  sizeBytes: number;
  modifiedAt: Date;
}

export interface IStorageProvider {
  /** Whether a bucket and credentials are set. Without them nothing is kept. */
  isConfigured(): boolean;
  /**
   * Best-effort liveness probe for the admin status panel. Never throws and is
   * time-bounded: returns `{ configured: false }` when no bucket/credentials
   * are set, else performs a cheap `HeadBucket` and reports `reachable`.
   */
  checkHealth(): Promise<ExternalDependencyHealth>;
  upload(file: Buffer, key: string, mimeType: string): Promise<UploadResult>;
  /** Without holding the file in memory. The body must have exactly
   *  `sizeBytes`, or the upload fails. */
  uploadStream(
    body: Readable,
    key: string,
    mimeType: string,
    sizeBytes: number,
  ): Promise<void>;
  /** Inside the storage, without the bytes passing through here. */
  copy(fromKey: string, toKey: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Null when there is no file with this key. */
  stat(key: string): Promise<StoredFileInfo | null>;
  /** Every file under a folder (`prefix` ends with `/`): the files of a
   *  device, or of an account. Returns how many went. */
  deletePrefix(prefix: string): Promise<number>;
  getSignedUrl(
    key: string,
    expiresInSeconds?: number,
    options?: SignedUrlOptions,
  ): Promise<string>;
  getBuffer(key: string): Promise<Buffer>;
  /**
   * Presigned PUT URL the browser uploads directly to. Lets the API stay out
   * of the byte path for large files (CSV imports, future bulk attachments).
   */
  getPresignedPutUrl(
    key: string,
    mimeType: string,
    expiresInSeconds?: number,
  ): Promise<string>;
  /**
   * Streams the object body without buffering it in memory. The import
   * orchestrator and batch worker iterate large CSVs row-by-row through this.
   */
  getDownloadStream(key: string): Promise<Readable>;
}
