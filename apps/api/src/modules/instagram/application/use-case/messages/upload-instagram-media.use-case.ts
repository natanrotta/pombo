import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import { inject, injectable } from "tsyringe";
import {
  INSTAGRAM_IMAGE,
  type InstagramMediaUploadDTO,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import { instagramMediaKey } from "@modules/instagram/domain/value-object/instagram-media";
import {
  BadRequestError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";

export interface UploadInstagramMediaInput {
  body: Readable;
  contentType: string;
  sizeBytes: number;
}

/** At once, in each process, per account. Each one holds up to 8 MB in memory
 *  until it is stored, and one account must not take it all. */
const MAX_UPLOADS = 3;
const uploading = new Map<string, number>();

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
};

/**
 * Keeps an image until it is sent. Instagram only takes a file by its URL, so
 * it goes to our storage, and Meta gets a link that lasts an hour. The bucket
 * deletes it after a day (`infra/RUNBOOK.md`).
 */
@injectable()
export class UploadInstagramMediaUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    { body, contentType, sizeBytes }: UploadInstagramMediaInput,
  ): Promise<InstagramMediaUploadDTO> {
    await this.instagram.credentials(accountId, deviceId);
    const mimeType = contentType.split(";")[0]!.trim().toLowerCase();
    const extension = EXTENSIONS[mimeType];
    if (!extension) {
      throw new BadRequestError(
        "This type of file cannot be sent",
        undefined,
        ErrorCodes.FILE_INVALID_TYPE,
      );
    }
    if (!Number.isInteger(sizeBytes) || sizeBytes < 1) {
      throw new BadRequestError(
        "The file is empty, or its size is not known",
        undefined,
        ErrorCodes.FILE_REQUIRED,
      );
    }
    if (sizeBytes > INSTAGRAM_IMAGE.maxBytes) {
      throw new BadRequestError(
        "The file is too large",
        undefined,
        ErrorCodes.MEDIA_TOO_LARGE,
      );
    }
    const { configured } = await this.storage.checkHealth();
    if (!configured) {
      throw new ServiceUnavailableError(
        "There is no storage for files",
        undefined,
        ErrorCodes.FILE_UPLOAD_FAILED,
      );
    }
    const mediaId = `${randomUUID()}.${extension}`;
    await limited(accountId, async () => {
      const file = await readAll(body, sizeBytes);
      await this.storage.upload(
        file,
        instagramMediaKey(deviceId, mediaId),
        mimeType,
      );
    });
    return { mediaId, mimeType, sizeBytes };
  }
}

async function limited(
  accountId: string,
  upload: () => Promise<void>,
): Promise<void> {
  const running = uploading.get(accountId) ?? 0;
  if (running >= MAX_UPLOADS) {
    throw new TooManyRequestsError("Too many uploads at once");
  }
  uploading.set(accountId, running + 1);
  try {
    await upload();
  } finally {
    const left = uploading.get(accountId)! - 1;
    if (left > 0) uploading.set(accountId, left);
    else uploading.delete(accountId);
  }
}

/** Never more than it announced: the size was checked before. */
async function readAll(body: Readable, sizeBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let received = 0;
  for await (const chunk of body as AsyncIterable<Buffer>) {
    received += chunk.length;
    if (received > sizeBytes) break;
    chunks.push(chunk);
  }
  if (received !== sizeBytes) {
    throw new BadRequestError("The file does not have the announced size");
  }
  return Buffer.concat(chunks);
}
