import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { inject, injectable } from "tsyringe";
import {
  MAX_UPLOAD_BYTES,
  type MediaUploadDTO,
  mediaKindOf,
  UPLOAD_MIME_TYPES,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { baseMimeType } from "@modules/conversations/domain/value-object/media-file";
import {
  uploadKey,
  UPLOADS_PER_DAY,
  uploadUsableUntil,
} from "@modules/conversations/domain/value-object/media-upload";
import {
  BadRequestError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { LimitPerKey } from "@shared/util/limit-per-key";
import { matchesMimeType, SNIFF_BYTES } from "@shared/util/sniff-mime-type";

export interface UploadMediaInput {
  body: Readable;
  contentType: string;
  /** As the client named it: shown, never used in a path. */
  fileName: string | null;
  /** From `Content-Length`: the body must have exactly this. */
  sizeBytes: number;
}

/** Each one holds a connection of the client and one of the storage for as
 *  long as the file takes: per account, and in all, in each process. */
const perAccount = new LimitPerKey(3, "Too many uploads at once");
const inAll = new LimitPerKey(8, "Too many uploads at once");

/** A client that stops sending, or drips bytes, would hold its slots (and
 *  those of everyone else, `inAll`) for nothing: it is cut. Only the time spent
 *  waiting for the client counts, never the storage's. */
export const UPLOAD_IDLE_MS = 15_000;
export const UPLOAD_GRACE_MS = 30_000;
export const UPLOAD_MIN_BYTES_PER_SECOND = 16 * 1024;

const invalidType = (): BadRequestError =>
  new BadRequestError(
    "This type of file cannot be sent",
    undefined,
    ErrorCodes.FILE_INVALID_TYPE,
  );

const wrongSize = (): BadRequestError =>
  new BadRequestError(
    "The file does not have the announced size",
    undefined,
    ErrorCodes.FILE_REQUIRED,
  );

const DAY_SECONDS = 24 * 60 * 60;

/**
 * Keeps a file that any channel of the account can then send, for 24 h
 * (`media: { id }` in a send). It goes to the storage as it arrives, without
 * being held in memory; its first bytes must match the declared type.
 *
 * There is no row for it: the file is at `uploads/{accountId}/{id}`, so the
 * path is what says whose it is, and the storage says its type and size
 * (`stat`). The storage expires it by itself (a lifecycle rule of the bucket).
 * An account uploads a limited number of files a day, counted in the cache.
 */
@injectable()
export class UploadMediaUseCase {
  constructor(
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
    @inject(DI_TOKENS.CacheProvider)
    private readonly cache: ICacheProvider,
  ) {}

  async execute(
    accountId: string,
    input: UploadMediaInput,
    now = new Date(),
  ): Promise<MediaUploadDTO> {
    if (!this.storage.isConfigured()) {
      throw new ServiceUnavailableError(
        "There is no storage for files",
        undefined,
        ErrorCodes.FILE_UPLOAD_FAILED,
      );
    }
    const mimeType = baseMimeType(input.contentType);
    const kind = mediaKindOf(mimeType);
    if (!kind || !UPLOAD_MIME_TYPES.includes(mimeType)) throw invalidType();
    const { sizeBytes } = input;
    if (!Number.isInteger(sizeBytes) || sizeBytes < 1) {
      throw new BadRequestError(
        "The file is empty, or its size is not known",
        undefined,
        ErrorCodes.FILE_REQUIRED,
      );
    }
    if (sizeBytes > MAX_UPLOAD_BYTES) {
      throw new BadRequestError(
        "The file is too large",
        undefined,
        ErrorCodes.MEDIA_TOO_LARGE,
      );
    }

    await this.count(accountId);

    const id = randomUUID();
    const storageKey = uploadKey(accountId, id);
    await perAccount.run(accountId, () =>
      inAll.run("all", async () => {
        const pace = new Pace(input.body);
        try {
          const { head, rest } = await readHead(pace, sizeBytes);
          if (!matchesMimeType(head, mimeType)) throw invalidType();
          const checked = exactly(pace, head, rest, sizeBytes);
          try {
            await this.storage.uploadStream(
              checked.stream,
              storageKey,
              mimeType,
              sizeBytes,
            );
          } catch (error) {
            // The client was cut, or sent more or less than it said: its error.
            if (pace.isTooSlow()) throw tooSlow();
            if (checked.isWrongSize()) throw wrongSize();
            throw error;
          }
        } finally {
          pace.stop();
        }
      }),
    );

    return {
      id,
      kind,
      mimeType,
      sizeBytes,
      fileName: input.fileName,
      usableUntil: uploadUsableUntil(now).toISOString(),
    };
  }

  /** Refuses the upload that passes the day's limit. Without the cache the
   *  limit is not kept: an upload is never refused for that. */
  private async count(accountId: string): Promise<void> {
    let used: number;
    try {
      used = await this.cache.increment(
        `media-uploads:${accountId}`,
        DAY_SECONDS,
      );
    } catch {
      return;
    }
    if (used > UPLOADS_PER_DAY) {
      throw new TooManyRequestsError(
        "The account has reached today's limit of uploaded files",
        undefined,
        ErrorCodes.UPLOAD_QUOTA_EXCEEDED,
      );
    }
  }
}

const tooSlow = (): BadRequestError =>
  new BadRequestError(
    "The file stopped arriving, or arrived too slowly",
    undefined,
    ErrorCodes.UPLOAD_TOO_SLOW,
  );

/** Reads the body, and cuts it when the client keeps it waiting. */
class Pace {
  private received = 0;
  private waitedMs = 0;
  private waitingSince: number | null = null;
  private cut: ((error: Error) => void) | null = null;
  private tooSlow = false;
  private readonly timer: NodeJS.Timeout;

  constructor(readonly body: Readable) {
    this.timer = setInterval(() => this.check(), 1000);
    this.timer.unref();
  }

  async next(rest: AsyncIterator<Buffer>): Promise<IteratorResult<Buffer>> {
    if (this.tooSlow) throw tooSlow();
    const since = Date.now();
    this.waitingSince = since;
    const stalled = new Promise<never>((_, reject) => {
      this.cut = reject;
    });
    try {
      const next = await Promise.race([rest.next(), stalled]);
      if (!next.done) this.received += next.value.length;
      return next;
    } finally {
      this.waitedMs += Date.now() - since;
      this.waitingSince = null;
      this.cut = null;
    }
  }

  isTooSlow(): boolean {
    return this.tooSlow;
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private check(): void {
    if (this.waitingSince === null) return;
    const waiting = Date.now() - this.waitingSince;
    const waited = this.waitedMs + waiting;
    const slow =
      waiting > UPLOAD_IDLE_MS ||
      (waited > UPLOAD_GRACE_MS &&
        (this.received * 1000) / waited < UPLOAD_MIN_BYTES_PER_SECOND);
    if (!slow) return;
    this.tooSlow = true;
    this.stop();
    this.cut?.(tooSlow());
    this.body.destroy();
  }
}

/** The first bytes, to look at, and the iterator of the rest. */
async function readHead(
  pace: Pace,
  sizeBytes: number,
): Promise<{ head: Buffer; rest: AsyncIterator<Buffer> }> {
  const want = Math.min(SNIFF_BYTES, sizeBytes);
  const rest = (pace.body as AsyncIterable<Buffer>)[Symbol.asyncIterator]();
  const chunks: Buffer[] = [];
  let length = 0;
  while (length < want) {
    const next = await pace.next(rest);
    if (next.done) break;
    chunks.push(next.value);
    length += next.value.length;
  }
  if (length === 0) throw wrongSize();
  return { head: Buffer.concat(chunks), rest };
}

/** The whole file, again, failing when it is not `sizeBytes` long. */
function exactly(
  pace: Pace,
  head: Buffer,
  rest: AsyncIterator<Buffer>,
  sizeBytes: number,
): { stream: Readable; isWrongSize: () => boolean } {
  let isWrong = false;
  async function* all(): AsyncGenerator<Buffer> {
    let received = head.length;
    if (received > sizeBytes) {
      isWrong = true;
      throw wrongSize();
    }
    yield head;
    for (;;) {
      const next = await pace.next(rest);
      if (next.done) break;
      received += next.value.length;
      if (received > sizeBytes) {
        isWrong = true;
        throw wrongSize();
      }
      yield next.value;
    }
    if (received !== sizeBytes) {
      isWrong = true;
      throw wrongSize();
    }
  }
  return { stream: Readable.from(all()), isWrongSize: () => isWrong };
}
