import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IMessageMediaRepository } from "@modules/conversations/domain/repository/message-media-repository.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";

const BATCH = 500;
/** In a row: then the storage is down, and the rest waits for the next run. */
const MAX_FAILURES_IN_A_ROW = 3;

/**
 * Deletes from the storage the files whose rows went away (a message, a
 * contact or a chat, with its device or account), and records when. A file
 * that cannot be deleted is tried again the next night, and the others of the
 * run go on.
 */
@injectable()
export class PurgeStoredFilesUseCase {
  constructor(
    @inject(DI_TOKENS.MessageMediaRepository)
    private readonly media: IMessageMediaRepository,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  /** Returns how many files were deleted. */
  async execute(): Promise<number> {
    if (!this.storage.isConfigured()) return 0;
    const startedAt = new Date();
    let total = 0;
    let failuresInARow = 0;
    for (;;) {
      const batch = await this.media.listDeletionsInternal(BATCH, startedAt);
      const deleted: string[] = [];
      const failed: string[] = [];
      for (const { id, storageKey } of batch) {
        if (failuresInARow >= MAX_FAILURES_IN_A_ROW) break;
        try {
          // Deleting a file that is not there is not an error.
          await this.storage.delete(storageKey);
          deleted.push(id);
          failuresInARow = 0;
        } catch (error) {
          failed.push(id);
          failuresInARow += 1;
          this.logger.warn(
            { err: error, storageKey },
            "stored file not deleted",
          );
        }
      }
      const now = new Date();
      await this.media.markDeletedInternal(deleted, now);
      await this.media.markFailedInternal(failed, now);
      total += deleted.length;
      if (batch.length < BATCH || failuresInARow >= MAX_FAILURES_IN_A_ROW) {
        return total;
      }
    }
  }
}
