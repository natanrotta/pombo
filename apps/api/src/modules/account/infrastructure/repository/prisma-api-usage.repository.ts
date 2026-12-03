import { injectable } from "tsyringe";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma } from "@generated/prisma/client";
import {
  type ApiUsageHour,
  hourOf,
  type IApiUsageRepository,
} from "@modules/account/domain/repository/api-usage-repository.interface";

@injectable()
export class PrismaApiUsageRepository implements IApiUsageRepository {
  async addInternal(
    accountId: string,
    hour: Date,
    count: number,
  ): Promise<void> {
    const start = hourOf(hour);
    try {
      // One statement (INSERT … ON CONFLICT): the flushes of several
      // processes add up instead of racing.
      await prisma.api_request_count.upsert({
        where: { account_id_hour: { account_id: accountId, hour: start } },
        create: { account_id: accountId, hour: start, count },
        update: { count: { increment: count } },
      });
    } catch (error) {
      // The account was deleted meanwhile: its counts went with it.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        return;
      }
      throw mapPrismaError(error);
    }
  }

  async hourly(accountId: string, since: Date): Promise<ApiUsageHour[]> {
    try {
      const rows = await prisma.api_request_count.findMany({
        where: { account_id: accountId, hour: { gte: hourOf(since) } },
        orderBy: { hour: "asc" },
        select: { hour: true, count: true },
      });
      return rows;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purgeInternal(before: Date): Promise<number> {
    try {
      const { count } = await prisma.api_request_count.deleteMany({
        where: { hour: { lt: before } },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
