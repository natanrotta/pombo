import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";

/**
 * The folders of the storage that hold everything of one device: the files of
 * its messages (`mediaKey`), and its photo and the photos of its chats
 * (`deviceAvatarKey`, `avatarKey`). Those builders must keep these prefixes.
 */
export const deviceFolders = (
  accountId: string,
  deviceId: string,
): string[] => [
  `media/${accountId}/${deviceId}/`,
  `avatars/${accountId}/${deviceId}/`,
];

/**
 * A device was deleted, and its rows with it: its files go too. After the
 * commit and best-effort: a file that stays is only unreachable, and a failure
 * here must never undo or fail the deletion.
 */
export async function deleteDeviceFiles(
  storage: IStorageProvider,
  logger: ILoggerProvider,
  accountId: string,
  deviceId: string,
): Promise<void> {
  if (!storage.isConfigured()) return;
  for (const folder of deviceFolders(accountId, deviceId)) {
    try {
      await storage.deletePrefix(folder);
    } catch (error) {
      logger.warn(
        {
          accountId,
          deviceId,
          error: error instanceof Error ? error.name : "unknown",
        },
        "the files of a deleted device were not all deleted",
      );
    }
  }
}
