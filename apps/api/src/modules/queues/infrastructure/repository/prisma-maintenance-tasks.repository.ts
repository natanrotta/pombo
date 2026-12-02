import { injectable } from "tsyringe";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type { WorkState } from "@shared/provider/queue-provider.interface";
import type { IMaintenanceTasksRepository } from "@modules/queues/domain/repository/maintenance-tasks-repository.interface";

@injectable()
export class PrismaMaintenanceTasksRepository implements IMaintenanceTasksRepository {
  async claimDue(
    names: readonly string[],
    day: string,
    now: Date,
    limit: number,
  ): Promise<string[]> {
    try {
      // A new task is due at once.
      await prisma.$executeRaw`
        INSERT INTO maintenance_task (name)
        SELECT unnest(${names}::text[])
        ON CONFLICT (name) DO NOTHING`;
      const rows = await prisma.$queryRaw<{ name: string }[]>`
        UPDATE maintenance_task SET ran_on = ${day}::date, claimed_at = ${now}
        WHERE name IN (
          SELECT name FROM maintenance_task
          WHERE name = ANY(${names}::text[])
            AND (ran_on IS NULL OR ran_on < ${day}::date)
          ORDER BY name
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING name`;
      return rows.map((row) => row.name);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async finish(name: string, deleted: number, now: Date): Promise<void> {
    try {
      await prisma.maintenance_task.updateMany({
        where: { name },
        data: { finished_at: now, deleted },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async reopen(name: string): Promise<boolean> {
    try {
      const { count } = await prisma.maintenance_task.updateMany({
        where: { name },
        data: { ran_on: null },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async stateOf(name: string): Promise<WorkState> {
    try {
      const row = await prisma.maintenance_task.findUnique({
        where: { name },
        select: { claimed_at: true, finished_at: true },
      });
      if (!row) return "gone";
      const { claimed_at: claimed, finished_at: finished } = row;
      return finished && (!claimed || finished >= claimed) ? "done" : "pending";
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
