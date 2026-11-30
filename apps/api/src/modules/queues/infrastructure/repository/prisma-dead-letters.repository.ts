import { injectable } from "tsyringe";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { recordDeadLetter } from "@core/database/record-dead-letter";
import type {
  dead_letter_status as Status,
  Prisma,
  queue_dead_letter as PrismaDeadLetter,
} from "@generated/prisma/client";
import type { QueueFailure } from "@shared/provider/queue-provider.interface";
import { DeadLetter } from "@modules/queues/domain/entity/dead-letter.entity";
import type {
  DeadLetterFilter,
  IDeadLettersRepository,
} from "@modules/queues/domain/repository/dead-letters-repository.interface";

const where = (
  { id, queue, errorKind }: DeadLetterFilter,
  statuses: Status[],
): Prisma.queue_dead_letterWhereInput => ({
  status: { in: statuses },
  ...(id === undefined ? {} : { id }),
  ...(queue === undefined ? {} : { queue }),
  ...(errorKind === undefined ? {} : { error_kind: errorKind }),
});

const UNSETTLED: Status[] = ["OPEN", "REDRIVEN"];
const NOT_OVER: Status[] = [...UNSETTLED, "REDRIVE_REQUESTED"];

@injectable()
export class PrismaDeadLettersRepository implements IDeadLettersRepository {
  private toEntity(row: PrismaDeadLetter): DeadLetter {
    return new DeadLetter({
      id: row.id,
      queue: row.queue,
      key: row.job_id,
      data: row.data,
      errorKind: row.error_kind,
      errorMessage: row.error_message,
      attempts: row.attempts,
      status: row.status,
      redriveCount: row.redrive_count,
      firstFailedAt: row.first_failed_at,
      lastFailedAt: row.last_failed_at,
      redrivenAt: row.redriven_at,
    });
  }

  async record(failure: QueueFailure): Promise<void> {
    try {
      await recordDeadLetter(prisma, failure);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async list(filter: DeadLetterFilter, limit: number): Promise<DeadLetter[]> {
    return this.find({
      where: where(filter, NOT_OVER),
      orderBy: { last_failed_at: "asc" },
      take: limit,
    });
  }

  async countOpen(): Promise<Record<string, number>> {
    try {
      const rows = await prisma.queue_dead_letter.groupBy({
        by: ["queue"],
        where: { status: "OPEN" },
        _count: true,
      });
      return Object.fromEntries(rows.map((row) => [row.queue, row._count]));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async requestRedrive(filter: DeadLetterFilter): Promise<number> {
    try {
      const { count } = await prisma.queue_dead_letter.updateMany({
        where: where(filter, ["OPEN"]),
        data: { status: "REDRIVE_REQUESTED" },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listRedriveRequests(
    queues: string[],
    limit: number,
  ): Promise<DeadLetter[]> {
    return this.find({
      where: { status: "REDRIVE_REQUESTED", queue: { in: queues } },
      orderBy: { last_failed_at: "asc" },
      take: limit,
    });
  }

  async markRedriven(id: string, now: Date): Promise<void> {
    try {
      // Already open again when it failed before this: that one wins.
      await prisma.queue_dead_letter.updateMany({
        where: { id, status: "REDRIVE_REQUESTED" },
        data: {
          status: "REDRIVEN",
          redriven_at: now,
          redrive_count: { increment: 1 },
        },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listUnsettled(
    before: Date,
    afterId: string,
    limit: number,
  ): Promise<DeadLetter[]> {
    return this.find({
      where: {
        status: { in: UNSETTLED },
        id: { gt: afterId },
        last_failed_at: { lt: before },
        OR: [{ redriven_at: null }, { redriven_at: { lt: before } }],
      },
      orderBy: { id: "asc" },
      take: limit,
    });
  }

  async resolve(letter: DeadLetter, now: Date): Promise<void> {
    await this.end(letter, { status: "RESOLVED", resolved_at: now });
  }

  async discard(letter: DeadLetter, note: string, now: Date): Promise<void> {
    await this.end(letter, {
      status: "DISCARDED",
      resolved_at: now,
      resolution_note: note,
    });
  }

  async purge(before: Date): Promise<number> {
    try {
      const { count } = await prisma.queue_dead_letter.deleteMany({
        where: {
          status: { in: ["RESOLVED", "DISCARDED"] },
          resolved_at: { lt: before },
        },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private async find(
    query: Prisma.queue_dead_letterFindManyArgs,
  ): Promise<DeadLetter[]> {
    try {
      const rows = await prisma.queue_dead_letter.findMany(query);
      return rows.map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private async end(
    letter: DeadLetter,
    data: Prisma.queue_dead_letterUpdateManyMutationInput,
  ): Promise<void> {
    try {
      await prisma.queue_dead_letter.updateMany({
        where: {
          id: letter.id,
          status: { in: NOT_OVER },
          last_failed_at: letter.lastFailedAt,
        },
        data,
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
