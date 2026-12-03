import { injectable } from "tsyringe";
import type { DeviceType, MediaStatus } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { recordDeadLetter } from "@core/database/record-dead-letter";
import type {
  media_status as PrismaMediaStatus,
  Prisma,
} from "@generated/prisma/client";
import type { AvatarTarget } from "@modules/conversations/domain/provider/channel.interface";
import type {
  IMessageMediaRepository,
  MessageMedia,
  StoredAvatar,
  StoredFileDeletion,
} from "@modules/conversations/domain/repository/message-media-repository.interface";
import type {
  AvatarWork,
  MediaStoreWork,
} from "@modules/conversations/domain/value-object/media-queues";
import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";

const WITH_TYPE = {
  message: { select: { chat: { select: { type: true } } } },
} as const;

type MediaRow = Prisma.message_mediaGetPayload<{ include: typeof WITH_TYPE }>;

const toMedia = (row: MediaRow): MessageMedia => ({
  id: row.id,
  accountId: row.account_id,
  deviceId: row.device_id,
  messageId: row.message_id,
  deviceType: row.message.chat.type,
  status: row.status.toLowerCase() as MediaStatus,
  storageKey: row.storage_key,
  mimeType: row.mime_type,
  uploadId: row.upload_id,
});

const run = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw mapPrismaError(error);
  }
};

@injectable()
export class PrismaMessageMediaRepository implements IMessageMediaRepository {
  find(accountId: string, mediaId: string): Promise<MessageMedia | null> {
    return run(async () => {
      const row = await prisma.message_media.findFirst({
        include: WITH_TYPE,
        where: { id: mediaId, account_id: accountId },
      });
      return row ? toMedia(row) : null;
    });
  }

  findByMessage(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<MessageMedia | null> {
    return run(async () => {
      const row = await prisma.message_media.findFirst({
        include: WITH_TYPE,
        where: {
          message_id: messageId,
          device_id: deviceId,
          account_id: accountId,
        },
      });
      return row ? toMedia(row) : null;
    });
  }

  findAvatar(accountId: string, chatId: string): Promise<StoredAvatar | null> {
    return run(async () => {
      const chat = await prisma.chat.findFirst({
        where: { id: chatId, account_id: accountId },
        select: {
          avatar_key: true,
          avatar_checked_at: true,
          contact: { select: { avatar_key: true, avatar_checked_at: true } },
        },
      });
      const key = chat?.contact?.avatar_key ?? chat?.avatar_key ?? null;
      const checkedAt =
        chat?.contact?.avatar_checked_at ?? chat?.avatar_checked_at ?? null;
      return key && checkedAt ? { storageKey: key, checkedAt } : null;
    });
  }

  claimPendingInternal(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<{ mediaId: string; since: Date }[]> {
    return run(async () => {
      const rows = await prisma.$queryRaw<{ id: string; created_at: Date }[]>`
        UPDATE message_media SET claimed_at = ${now}
        WHERE id IN (
          SELECT id FROM message_media
          WHERE status = 'PENDING'
            AND (claimed_at IS NULL OR claimed_at < ${before})
          ORDER BY created_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING id, created_at`;
      return rows.map((row) => ({ mediaId: row.id, since: row.created_at }));
    });
  }

  findInternal(mediaId: string): Promise<MessageMedia | null> {
    return run(async () => {
      const row = await prisma.message_media.findUnique({
        include: WITH_TYPE,
        where: { id: mediaId },
      });
      return row ? toMedia(row) : null;
    });
  }

  markStoredInternal(
    mediaId: string,
    stored: { storageKey: string; sizeBytes: number; mimeType: string },
    now: Date,
  ): Promise<boolean> {
    return run(async () => {
      const { count } = await prisma.message_media.updateMany({
        where: { id: mediaId, status: "PENDING" },
        data: {
          status: "STORED",
          storage_key: stored.storageKey,
          size_bytes: stored.sizeBytes,
          mime_type: stored.mimeType,
          stored_at: now,
        },
      });
      return count > 0;
    });
  }

  async settleInternal(
    mediaId: string,
    status: Extract<PrismaMediaStatus, "UNAVAILABLE" | "NOT_STORED">,
  ): Promise<void> {
    await run(() =>
      prisma.message_media.updateMany({
        where: { id: mediaId, status: "PENDING" },
        data: { status },
      }),
    );
  }

  async failInternal(failure: QueueFailure<MediaStoreWork>): Promise<void> {
    await run(() =>
      prisma.$transaction(async (tx) => {
        const isNew = await recordDeadLetter(tx, failure);
        if (!isNew || !failure.work) return;
        await tx.message_media.updateMany({
          where: { id: failure.work.mediaId, status: "PENDING" },
          data: { status: "FAILED" },
        });
      }),
    );
  }

  reopenInternal(mediaId: string): Promise<boolean> {
    return run(async () => {
      const { count } = await prisma.message_media.updateMany({
        where: { id: mediaId, status: { in: ["PENDING", "FAILED"] } },
        data: { status: "PENDING", claimed_at: null },
      });
      return count > 0;
    });
  }

  stateInternal(mediaId: string): Promise<WorkState> {
    return run(async () => {
      const row = await prisma.message_media.findUnique({
        where: { id: mediaId },
        select: { status: true },
      });
      switch (row?.status) {
        case undefined:
          return "gone";
        case "PENDING":
          return "pending";
        case "FAILED":
          return "failed";
        default:
          return "done";
      }
    });
  }

  claimAvatarChecksInternal(
    types: DeviceType[],
    before: Date,
    now: Date,
    limit: number,
  ): Promise<string[]> {
    if (types.length === 0) return Promise.resolve([]);
    return run(async () => {
      // Never waits for a chat in use: the connector locks it to save a message.
      const rows = await prisma.$queryRaw<{ id: string }[]>`
        UPDATE chat SET avatar_checked_at = ${now}
        WHERE id IN (
          SELECT id FROM chat
          WHERE type::text = ANY(${types}::text[])
            AND deleted_at IS NULL
            AND (avatar_checked_at IS NULL OR avatar_checked_at < ${before})
          ORDER BY avatar_checked_at NULLS FIRST
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING id`;
      return rows.map((row) => row.id);
    });
  }

  avatarTargetInternal(
    chatId: string,
  ): Promise<(AvatarTarget & { deviceType: DeviceType }) | null> {
    return run(async () => {
      const chat = await prisma.chat.findUnique({
        where: { id: chatId },
        select: {
          account_id: true,
          device_id: true,
          type: true,
          is_group: true,
          jid: true,
          phone: true,
          igsid: true,
          username: true,
        },
      });
      return chat
        ? {
            accountId: chat.account_id,
            deviceId: chat.device_id,
            deviceType: chat.type,
            chatId,
            isGroup: chat.is_group,
            jid: chat.jid,
            phone: chat.phone,
            igsid: chat.igsid,
            username: chat.username,
          }
        : null;
    });
  }

  setAvatarInternal(
    chatId: string,
    storageKey: string | null,
    now: Date,
  ): Promise<boolean> {
    return run(async () => {
      const chat = await prisma.chat.findUnique({
        where: { id: chatId },
        select: { contact_id: true, is_group: true },
      });
      const data = { avatar_key: storageKey, avatar_checked_at: now };
      if (chat?.contact_id) {
        const { count } = await prisma.contact.updateMany({
          where: { id: chat.contact_id },
          data,
        });
        return count > 0;
      }
      if (chat?.is_group) {
        const { count } = await prisma.chat.updateMany({
          where: { id: chatId },
          data,
        });
        return count > 0;
      }
      return false;
    });
  }

  async failAvatarInternal(failure: QueueFailure<AvatarWork>): Promise<void> {
    await run(() => prisma.$transaction((tx) => recordDeadLetter(tx, failure)));
  }

  chatExistsInternal(chatId: string): Promise<boolean> {
    return run(
      async () => (await prisma.chat.count({ where: { id: chatId } })) > 0,
    );
  }

  async forgetInternal(file: {
    storageKey: string;
    accountId: string;
    source: string;
  }): Promise<void> {
    await run(() =>
      prisma.stored_file_deletion.createMany({
        data: [
          {
            storage_key: file.storageKey,
            account_id: file.accountId,
            source: file.source,
          },
        ],
        skipDuplicates: true,
      }),
    );
  }

  listDeletionsInternal(
    limit: number,
    failedSince: Date,
  ): Promise<StoredFileDeletion[]> {
    return run(async () => {
      const rows = await prisma.stored_file_deletion.findMany({
        where: {
          deleted_at: null,
          OR: [{ failed_at: null }, { failed_at: { lt: failedSince } }],
        },
        orderBy: { requested_at: "asc" },
        take: limit,
        select: { id: true, storage_key: true },
      });
      return rows.map((row) => ({ id: row.id, storageKey: row.storage_key }));
    });
  }

  async markDeletedInternal(ids: string[], now: Date): Promise<void> {
    if (ids.length === 0) return;
    await run(() =>
      prisma.stored_file_deletion.updateMany({
        where: { id: { in: ids }, deleted_at: null },
        data: { deleted_at: now },
      }),
    );
  }

  async markFailedInternal(ids: string[], now: Date): Promise<void> {
    if (ids.length === 0) return;
    await run(() =>
      prisma.stored_file_deletion.updateMany({
        where: { id: { in: ids }, deleted_at: null },
        data: { failed_at: now },
      }),
    );
  }
}
