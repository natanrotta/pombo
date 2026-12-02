import { injectable } from "tsyringe";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type { media_upload as MediaUploadRow } from "@generated/prisma/client";
import type {
  IMediaUploadsRepository,
  MediaUpload,
} from "@modules/conversations/domain/repository/media-uploads-repository.interface";

/** Each delete is short: the trigger writes one row per file. */
const PURGE_BATCH = 1000;

const toUpload = (row: MediaUploadRow): MediaUpload => ({
  id: row.id,
  accountId: row.account_id,
  storageKey: row.storage_key,
  mimeType: row.mime_type,
  sizeBytes: row.size_bytes,
  fileName: row.file_name,
  createdAt: row.created_at,
});

const run = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw mapPrismaError(error);
  }
};

@injectable()
export class PrismaMediaUploadsRepository implements IMediaUploadsRepository {
  create(
    upload: Omit<MediaUpload, "createdAt">,
    now: Date,
  ): Promise<MediaUpload> {
    return run(async () =>
      toUpload(
        await prisma.media_upload.create({
          data: {
            id: upload.id,
            account_id: upload.accountId,
            storage_key: upload.storageKey,
            mime_type: upload.mimeType,
            size_bytes: upload.sizeBytes,
            file_name: upload.fileName,
            created_at: now,
          },
        }),
      ),
    );
  }

  find(accountId: string, uploadId: string): Promise<MediaUpload | null> {
    return run(async () => {
      const row = await prisma.media_upload.findFirst({
        where: { id: uploadId, account_id: accountId },
      });
      return row ? toUpload(row) : null;
    });
  }

  usage(
    accountId: string,
    since: Date,
  ): Promise<{ count: number; bytes: number }> {
    return run(async () => {
      const { _count, _sum } = await prisma.media_upload.aggregate({
        where: { account_id: accountId, created_at: { gte: since } },
        _count: { _all: true },
        _sum: { size_bytes: true },
      });
      return { count: _count._all, bytes: _sum.size_bytes ?? 0 };
    });
  }

  findInternal(uploadId: string): Promise<MediaUpload | null> {
    return run(async () => {
      const row = await prisma.media_upload.findUnique({
        where: { id: uploadId },
      });
      return row ? toUpload(row) : null;
    });
  }

  purgeInternal(before: Date): Promise<number> {
    return run(async () => {
      let deleted = 0;
      for (;;) {
        const rows = await prisma.media_upload.findMany({
          select: { id: true },
          where: { created_at: { lt: before } },
          orderBy: { created_at: "asc" },
          take: PURGE_BATCH,
        });
        if (rows.length === 0) return deleted;
        const { count } = await prisma.media_upload.deleteMany({
          where: { id: { in: rows.map((row) => row.id) } },
        });
        deleted += count;
        if (rows.length < PURGE_BATCH) return deleted;
      }
    });
  }
}
