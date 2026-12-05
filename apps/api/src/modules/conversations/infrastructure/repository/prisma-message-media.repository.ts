import { injectable } from "tsyringe";
import type { DeviceType, MediaStatus } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { recordDeadLetter } from "@core/database/record-dead-letter";
import type { Prisma } from "@generated/prisma/client";
import type { AvatarTarget } from "@modules/conversations/domain/provider/channel.interface";
import type {
  ClaimedMedia,
  IMessageMediaRepository,
  MessageMedia,
  StoredAvatar,
} from "@modules/conversations/domain/repository/message-media-repository.interface";
import type { AvatarWork } from "@modules/conversations/domain/value-object/media-queues";
import type { QueueFailure } from "@shared/provider/queue-provider.interface";

const MEDIA = {
  id: true,
  account_id: true,
  device_id: true,
  media_status: true,
  media_key: true,
  media_mime_type: true,
  deleted_at: true,
  chat: { select: { type: true } },
} as const satisfies Prisma.messageSelect;

type MediaRow = Prisma.messageGetPayload<{ select: typeof MEDIA }>;

/** A message without media has none. One that was deleted lost its file, even
 *  before the loop cleared the row. */
const toMedia = (row: MediaRow): MessageMedia | null =>
  row.media_status === null
    ? null
    : {
        id: row.id,
        accountId: row.account_id,
        deviceId: row.device_id,
        messageId: row.id,
        deviceType: row.chat.type,
        status: (row.deleted_at === null
          ? row.media_status.toLowerCase()
          : "unavailable") as MediaStatus,
        storageKey: row.deleted_at === null ? row.media_key : null,
        mimeType: row.media_mime_type,
      };

const run = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw mapPrismaError(error);
  }
};

@injectable()
export class PrismaMessageMediaRepository implements IMessageMediaRepository {
  find(accountId: string, messageId: string): Promise<MessageMedia | null> {
    return run(async () => {
      const row = await prisma.message.findFirst({
        select: MEDIA,
        where: { id: messageId, account_id: accountId },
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
      const row = await prisma.message.findFirst({
        select: MEDIA,
        where: { id: messageId, device_id: deviceId, account_id: accountId },
      });
      return row ? toMedia(row) : null;
    });
  }

  findAvatar(accountId: string, chatId: string): Promise<StoredAvatar | null> {
    return run(async () => {
      const chat = await prisma.chat.findFirst({
        where: { id: chatId, account_id: accountId },
        select: { avatar_key: true, avatar_checked_at: true },
      });
      return chat?.avatar_key && chat.avatar_checked_at
        ? { storageKey: chat.avatar_key, checkedAt: chat.avatar_checked_at }
        : null;
    });
  }

  isKeyUsed(accountId: string, storageKey: string): Promise<boolean> {
    return run(
      async () =>
        (await prisma.message.count({
          where: { account_id: accountId, media_key: storageKey },
          take: 1,
        })) > 0,
    );
  }

  claimPendingInternal(
    now: Date,
    limit: number,
    retryAt: (attempts: number) => Date,
  ): Promise<ClaimedMedia[]> {
    return run(() =>
      prisma.$transaction(async (tx) => {
        // Never waits for a row in use: whoever holds it is storing it, or
        // another process took it in this same round.
        const due = await tx.$queryRaw<
          { id: string; media_attempts: number }[]
        >`
          SELECT id, media_attempts FROM message
          WHERE media_status = 'PENDING'
            AND (media_next_at IS NULL OR media_next_at <= ${now})
          ORDER BY media_next_at NULLS FIRST
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED`;
        const claimed: ClaimedMedia[] = [];
        for (const row of due) {
          const attempts = row.media_attempts + 1;
          // `updated_at` stays: it can be the time of a receipt.
          await tx.$executeRaw`
            UPDATE message
            SET media_attempts = ${attempts}, media_next_at = ${retryAt(attempts)}
            WHERE id = ${row.id}`;
          claimed.push({ messageId: row.id, attempts });
        }
        return claimed;
      }),
    );
  }

  findInternal(messageId: string): Promise<MessageMedia | null> {
    return run(async () => {
      const row = await prisma.message.findUnique({
        select: MEDIA,
        where: { id: messageId },
      });
      return row ? toMedia(row) : null;
    });
  }

  markStoredInternal(
    messageId: string,
    stored: { storageKey: string; sizeBytes: number; mimeType: string },
  ): Promise<boolean> {
    return run(async () => {
      const count = await prisma.$executeRaw`
        UPDATE message SET
          media_status = 'STORED', media_key = ${stored.storageKey},
          media_size = ${stored.sizeBytes}, media_mime_type = ${stored.mimeType},
          media_next_at = NULL
        WHERE id = ${messageId} AND media_status = 'PENDING'
          AND deleted_at IS NULL`;
      return count > 0;
    });
  }

  async settleInternal(
    messageId: string,
    status: "UNAVAILABLE" | "NOT_STORED" | "FAILED",
  ): Promise<void> {
    await run(
      () => prisma.$executeRaw`
        UPDATE message
        SET media_status = ${status}::media_status, media_next_at = NULL
        WHERE id = ${messageId} AND media_status = 'PENDING'`,
    );
  }

  releaseDeletedInternal(limit: number): Promise<string[]> {
    return run(() =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          UPDATE message SET media_status = 'UNAVAILABLE', media_next_at = NULL
          WHERE media_status = 'PENDING' AND deleted_at IS NOT NULL`;
        const freed = await tx.$queryRaw<{ media_key: string }[]>`
          WITH gone AS (
            SELECT id, media_key FROM message
            WHERE deleted_at IS NOT NULL AND media_key IS NOT NULL
            ORDER BY id
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED)
          UPDATE message m
          SET media_key = NULL, media_status = 'UNAVAILABLE', media_next_at = NULL
          FROM gone WHERE m.id = gone.id
          RETURNING gone.media_key`;
        const keys = [...new Set(freed.map((row) => row.media_key))];
        if (keys.length === 0) return [];
        // A message sent again has the file of the one that failed.
        const kept = await tx.message.findMany({
          where: { media_key: { in: keys } },
          select: { media_key: true },
          distinct: ["media_key"],
        });
        const inUse = new Set(kept.map((row) => row.media_key));
        return keys.filter((key) => !inUse.has(key));
      }),
    );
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
  ): Promise<{ saved: boolean; replaced: string | null }> {
    return run(async () => {
      const [row] = await prisma.$queryRaw<{ replaced: string | null }[]>`
        UPDATE chat c
        SET avatar_key = ${storageKey}, avatar_checked_at = ${now}
        FROM (SELECT id, avatar_key FROM chat WHERE id = ${chatId} FOR UPDATE) old
        WHERE c.id = old.id
        RETURNING old.avatar_key AS replaced`;
      if (!row) return { saved: false, replaced: null };
      return {
        saved: true,
        replaced: row.replaced === storageKey ? null : row.replaced,
      };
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
}
