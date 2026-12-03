import { injectable } from "tsyringe";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { recordDeadLetter } from "@core/database/record-dead-letter";
import { Prisma } from "@generated/prisma/client";
import { HistorySync } from "@modules/devices/domain/entity/history-sync.entity";
import type {
  HistoryChat,
  HistorySyncEnd,
  IHistorySyncsRepository,
} from "@modules/devices/domain/repository/history-syncs-repository.interface";
import {
  ACTIVE_HISTORY_SYNC_STATUSES,
  type HistorySyncWork,
} from "@modules/devices/domain/value-object/history-sync";
import { ErrorCodes } from "@shared/error/error-codes";
import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";

const WITH_DEVICE = { device: { select: { name: true } } } as const;

type HistorySyncRow = Prisma.history_syncGetPayload<{
  include: typeof WITH_DEVICE;
}>;

const ACTIVE = { in: [...ACTIVE_HISTORY_SYNC_STATUSES] };

const toEntity = (row: HistorySyncRow): HistorySync =>
  new HistorySync({
    id: row.id,
    accountId: row.account_id,
    deviceId: row.device_id,
    deviceName: row.device.name,
    trigger: row.trigger,
    status: row.status,
    total: row.total,
    done: row.done,
    errorCode: row.error_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  });

const run = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw mapPrismaError(error);
  }
};

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002";

@injectable()
export class PrismaHistorySyncsRepository implements IHistorySyncsRepository {
  findActive(accountId: string, deviceId: string): Promise<HistorySync | null> {
    return run(async () => {
      const row = await prisma.history_sync.findFirst({
        include: WITH_DEVICE,
        where: { account_id: accountId, device_id: deviceId, status: ACTIVE },
      });
      return row ? toEntity(row) : null;
    });
  }

  async createManual(
    accountId: string,
    deviceId: string,
  ): Promise<HistorySync | null> {
    try {
      const row = await prisma.history_sync.create({
        include: WITH_DEVICE,
        data: { account_id: accountId, device_id: deviceId, trigger: "MANUAL" },
      });
      return toEntity(row);
    } catch (error) {
      // `history_sync_active_key`: another start won the race.
      if (isUniqueViolation(error)) return null;
      throw mapPrismaError(error);
    }
  }

  list(accountId: string, filter: { active: boolean }): Promise<HistorySync[]> {
    return run(async () => {
      const rows = await prisma.history_sync.findMany({
        include: WITH_DEVICE,
        where: {
          account_id: accountId,
          ...(filter.active && { status: ACTIVE }),
        },
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        take: 50,
      });
      return rows.map(toEntity);
    });
  }

  findById(accountId: string, id: string): Promise<HistorySync | null> {
    return run(async () => {
      const row = await prisma.history_sync.findFirst({
        include: WITH_DEVICE,
        where: { id, account_id: accountId },
      });
      return row ? toEntity(row) : null;
    });
  }

  cancel(
    accountId: string,
    id: string,
    now: Date,
  ): Promise<HistorySync | null> {
    return run(async () => {
      await prisma.history_sync.updateMany({
        where: { id, account_id: accountId, status: ACTIVE },
        data: { status: "CANCELED", canceled_at: now, finished_at: now },
      });
      return this.findById(accountId, id);
    });
  }

  closeIdlePairing(
    accountId: string,
    deviceId: string,
    idleSince: Date,
    now: Date,
  ): Promise<boolean> {
    return run(async () => {
      const { count } = await prisma.history_sync.updateMany({
        where: {
          account_id: accountId,
          device_id: deviceId,
          trigger: "PAIRING",
          status: ACTIVE,
          updated_at: { lt: idleSince },
        },
        data: { status: "DONE", finished_at: now },
      });
      return count > 0;
    });
  }

  findInternal(id: string): Promise<HistorySync | null> {
    return run(async () => {
      const row = await prisma.history_sync.findUnique({
        include: WITH_DEVICE,
        where: { id },
      });
      return row ? toEntity(row) : null;
    });
  }

  startInternal(id: string, now: Date): Promise<boolean> {
    return run(async () => {
      const { count } = await prisma.history_sync.updateMany({
        where: { id, status: ACTIVE },
        data: { status: "RUNNING", started_at: now },
      });
      return count > 0;
    });
  }

  progressInternal(
    id: string,
    progress: { done: number; total: number },
  ): Promise<boolean> {
    return run(async () => {
      const { count } = await prisma.history_sync.updateMany({
        where: { id, status: "RUNNING" },
        data: progress,
      });
      return count > 0;
    });
  }

  finishInternal(
    id: string,
    end: HistorySyncEnd,
    errorCode: string | null,
    now: Date,
  ): Promise<boolean> {
    return run(async () => {
      const { count } = await prisma.history_sync.updateMany({
        where: { id, status: ACTIVE },
        data: { status: end, error_code: errorCode, finished_at: now },
      });
      return count > 0;
    });
  }

  listChatsInternal(deviceId: string): Promise<HistoryChat[]> {
    return run(
      () => prisma.$queryRaw<HistoryChat[]>`
        SELECT c.id, c.jid FROM chat c
        WHERE c.device_id = ${deviceId} AND c.jid IS NOT NULL
          -- A chat the person deleted stays out of a manual sync.
          AND c.deleted_at IS NULL
          AND EXISTS (
            SELECT 1 FROM message m
            WHERE m.chat_id = c.id AND m.wa_message_id IS NOT NULL)
        ORDER BY c.id`,
    );
  }

  claimPendingInternal(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<{ syncId: string; since: Date }[]> {
    return run(async () => {
      const rows = await prisma.$queryRaw<{ id: string; created_at: Date }[]>`
        UPDATE history_sync SET claimed_at = ${now}
        WHERE id IN (
          SELECT id FROM history_sync
          WHERE trigger = 'MANUAL' AND status IN ('QUEUED', 'RUNNING')
            AND (claimed_at IS NULL OR claimed_at < ${before})
          ORDER BY created_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING id, created_at`;
      return rows.map((row) => ({ syncId: row.id, since: row.created_at }));
    });
  }

  async failInternal(failure: QueueFailure<HistorySyncWork>): Promise<void> {
    await run(() =>
      prisma.$transaction(async (tx) => {
        const isNew = await recordDeadLetter(tx, failure);
        if (!isNew || !failure.work) return;
        await tx.history_sync.updateMany({
          where: { id: failure.work.syncId, status: ACTIVE },
          data: {
            status: "FAILED",
            error_code: ErrorCodes.WHATSAPP_REQUEST_FAILED,
            finished_at: failure.failedAt,
          },
        });
      }),
    );
  }

  reopenInternal(id: string): Promise<boolean> {
    return run(async () => {
      const { count } = await prisma.history_sync.updateMany({
        where: { id, status: ACTIVE },
        data: { claimed_at: null },
      });
      return count > 0;
    });
  }

  stateInternal(id: string): Promise<WorkState> {
    return run(async () => {
      const row = await prisma.history_sync.findUnique({
        where: { id },
        select: { status: true },
      });
      switch (row?.status) {
        case undefined:
          return "gone";
        case "QUEUED":
        case "RUNNING":
          return "pending";
        case "FAILED":
          return "failed";
        default:
          return "done";
      }
    });
  }
}
