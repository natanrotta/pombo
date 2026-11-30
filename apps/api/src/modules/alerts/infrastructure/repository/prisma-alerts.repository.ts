import { injectable } from "tsyringe";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type {
  DueAlert,
  IAlertsRepository,
  NewAlert,
} from "@modules/alerts/domain/repository/alerts-repository.interface";
import type { ProblemKind } from "@modules/alerts/domain/value-object/problem";

const MAX_DUE = 20;

/** Every change is one conditional statement, so several API processes can run
 *  the same check. */
@injectable()
export class PrismaAlertsRepository implements IAlertsRepository {
  async open(alert: NewAlert, now: Date): Promise<void> {
    const { key, kind } = alert;
    try {
      const { count } = await prisma.alert.createMany({
        data: [
          {
            key,
            kind,
            device_id: alert.deviceId,
            opened_at: now,
            notify_at: alert.notifyAt,
            attempt_at: now,
          },
        ],
        skipDuplicates: true,
      });
      if (count > 0) return;
      // It came back before its end was told: nothing changed for the operator.
      await prisma.alert.updateMany({
        where: { key, resolved_at: { not: null } },
        data: { resolved_at: null },
      });
      if (!alert.urgent) return;
      await prisma.alert.updateMany({
        where: { key, kind: { not: kind } },
        data: {
          kind,
          opened_at: now,
          notify_at: alert.notifyAt,
          attempt_at: now,
        },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async resolve(key: string, now: Date): Promise<void> {
    try {
      await prisma.alert.deleteMany({ where: { key, told_kind: null } });
      await prisma.alert.updateMany({
        where: { key, told_kind: { not: null }, resolved_at: null },
        data: { resolved_at: now, attempt_at: now },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async discard(keys: string[]): Promise<void> {
    try {
      await prisma.alert.deleteMany({ where: { key: { in: keys } } });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async claimDue(
    now: Date,
    leaseUntil: Date,
    remind: { kinds: ProblemKind[]; toldBefore: Date },
  ): Promise<DueAlert[]> {
    try {
      const rows = await prisma.alert.findMany({
        where: {
          attempt_at: { lte: now },
          OR: [
            { resolved_at: { not: null } },
            {
              notify_at: { lte: now },
              OR: [
                { told_kind: null },
                { NOT: { told_kind: { equals: prisma.alert.fields.kind } } },
                {
                  kind: { in: remind.kinds },
                  told_at: { lt: remind.toldBefore },
                },
              ],
            },
          ],
        },
        orderBy: { opened_at: "asc" },
        take: MAX_DUE,
      });
      const claimed: DueAlert[] = [];
      for (const row of rows) {
        const { count } = await prisma.alert.updateMany({
          // Unchanged since it was read, or somebody else has it.
          where: {
            key: row.key,
            attempt_at: row.attempt_at,
            kind: row.kind,
            resolved_at: row.resolved_at,
          },
          data: { attempt_at: leaseUntil },
        });
        if (count === 0) continue;
        claimed.push({
          key: row.key,
          deviceId: row.device_id,
          // The end is about what the operator knows.
          kind: (row.resolved_at
            ? (row.told_kind ?? row.kind)
            : row.kind) as ProblemKind,
          openedAt: row.opened_at,
          resolvedAt: row.resolved_at,
        });
      }
      return claimed;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async markTold(alert: DueAlert, now: Date): Promise<void> {
    const { key, kind } = alert;
    try {
      if (alert.resolvedAt === null) {
        await prisma.alert.updateMany({
          where: { key, kind },
          data: { told_kind: kind, told_at: now, attempt_at: now },
        });
        return;
      }
      const { count } = await prisma.alert.deleteMany({
        where: { key, resolved_at: { not: null } },
      });
      if (count > 0) return;
      // It came back while its end was being told, so it is news again.
      await prisma.alert.updateMany({
        where: { key },
        data: { told_kind: null, attempt_at: now },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
