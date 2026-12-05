import { injectable } from "tsyringe";
import type { HistorySyncProgressDTO } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { HistorySync } from "@modules/devices/domain/entity/history-sync.entity";
import type {
  HistoryChat,
  IHistorySyncsRepository,
} from "@modules/devices/domain/repository/history-syncs-repository.interface";
import type { HistorySyncStatus } from "@modules/devices/domain/value-object/history-sync";

/** The dashboards' channel (`pg-live-events.listener.ts`). */
const LIVE_EVENTS = "live_events";

interface PairingRow {
  device_id: string;
  account_id: string;
  name: string;
  created_at: Date;
  sync_history: boolean;
  history_progress: number;
  history_progress_at: Date;
}

const PAIRING_COLUMNS = `
  w.device_id, d.account_id, d.name, d.created_at, w.sync_history,
  w.history_progress, w.history_progress_at`;

/** Running while it is open and the phone still feeds it; then DONE when it
 *  reached 100 or the phone went quiet, CANCELED when it was turned off. */
const statusOf = (row: PairingRow, idleSince: Date): HistorySyncStatus => {
  if (row.history_progress >= 100) return "DONE";
  if (!row.sync_history) return "CANCELED";
  return row.history_progress_at < idleSince ? "DONE" : "RUNNING";
};

const toEntity = (row: PairingRow, idleSince: Date): HistorySync => {
  const status = statusOf(row, idleSince);
  return new HistorySync({
    id: row.device_id,
    accountId: row.account_id,
    deviceId: row.device_id,
    deviceName: row.name,
    trigger: "PAIRING",
    status,
    total: 100,
    done: Math.min(row.history_progress, 100),
    errorCode: null,
    createdAt: row.created_at,
    updatedAt: row.history_progress_at,
    startedAt: row.created_at,
    finishedAt: status === "RUNNING" ? null : row.history_progress_at,
  });
};

const run = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw mapPrismaError(error);
  }
};

@injectable()
export class PrismaHistorySyncsRepository implements IHistorySyncsRepository {
  listPairing(
    accountId: string,
    idleSince: Date,
    filter: { active: boolean },
  ): Promise<HistorySync[]> {
    return run(async () => {
      const rows = await prisma.$queryRawUnsafe<PairingRow[]>(
        `SELECT ${PAIRING_COLUMNS}
         FROM device_whatsapp w JOIN device d ON d.id = w.device_id
         WHERE d.account_id = $1 AND w.history_progress IS NOT NULL
         ORDER BY d.created_at DESC`,
        accountId,
      );
      return rows
        .map((row) => toEntity(row, idleSince))
        .filter((sync) => !filter.active || sync.isActive);
    });
  }

  stopPairing(
    accountId: string,
    deviceId: string,
    idleSince: Date,
  ): Promise<HistorySync | null> {
    return run(() =>
      prisma.$transaction(async (tx) => {
        const [before] = await tx.$queryRawUnsafe<PairingRow[]>(
          `SELECT ${PAIRING_COLUMNS}
           FROM device_whatsapp w JOIN device d ON d.id = w.device_id
           WHERE d.account_id = $1 AND w.device_id = $2
           FOR UPDATE OF w`,
          accountId,
          deviceId,
        );
        if (!before) return null;
        if (before.sync_history) {
          // The connector stops storing what the pairing still sends.
          await tx.$executeRaw`
            UPDATE device_whatsapp SET sync_history = false, updated_at = now()
            WHERE device_id = ${deviceId}`;
        }
        if (before.history_progress === null) return null; // nothing shown
        const wasRunning = statusOf(before, idleSince) === "RUNNING";
        const after = toEntity({ ...before, sync_history: false }, idleSince);
        if (wasRunning) {
          const { id, status, done, total } = after.toJSON();
          await this.notify(tx, accountId, deviceId, {
            id,
            status,
            done,
            total,
            errorCode: null,
          });
        }
        return after;
      }),
    );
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

  notifyInternal(
    accountId: string,
    deviceId: string,
    progress: HistorySyncProgressDTO,
  ): Promise<void> {
    return run(() => this.notify(prisma, accountId, deviceId, progress));
  }

  /** The notice the connector sends too (`{a, t, d, s}`). */
  private async notify(
    db: Pick<typeof prisma, "$executeRaw">,
    accountId: string,
    deviceId: string,
    progress: HistorySyncProgressDTO,
  ): Promise<void> {
    const notice = JSON.stringify({
      a: accountId,
      t: "history_sync.progress",
      d: deviceId,
      s: progress,
    });
    await db.$executeRaw`SELECT pg_notify(${LIVE_EVENTS}, ${notice})`;
  }
}
