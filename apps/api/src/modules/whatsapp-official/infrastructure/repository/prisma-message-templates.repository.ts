import { randomUUID } from "node:crypto";
import { injectable } from "tsyringe";
import type { TemplateSyncDTO } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { recordDeadLetter } from "@core/database/record-dead-letter";
import { Prisma } from "@generated/prisma/client";
import type {
  message_template as PrismaTemplate,
  message_template_sync as PrismaSync,
} from "@generated/prisma/client";
import { MessageTemplate } from "@modules/whatsapp-official/domain/entity/message-template.entity";
import type {
  MetaTemplate,
  MetaTemplatesPage,
} from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type {
  IMessageTemplatesRepository,
  StaleSyncCutoffs,
  TemplateChange,
  TemplateSync,
} from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { TemplatePageWork } from "@modules/whatsapp-official/domain/value-object/official-queues";
import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";

@injectable()
export class PrismaMessageTemplatesRepository implements IMessageTemplatesRepository {
  private toEntity(row: PrismaTemplate): MessageTemplate {
    return new MessageTemplate({
      id: row.id,
      officialAccountId: row.official_account_id,
      metaTemplateId: row.meta_template_id,
      name: row.name,
      language: row.language,
      category: row.category,
      status: row.status,
      quality: row.quality,
      rejectedReason: row.rejected_reason,
      parameterFormat: row.parameter_format,
      components: row.components as unknown[],
      updatedAt: row.updated_at,
    });
  }

  private toSync(row: PrismaSync): TemplateSyncDTO {
    return {
      status: row.status,
      savedTemplates: row.saved_templates,
      errorReason: row.error_reason,
      startedAt: row.started_at.toISOString(),
      finishedAt: row.finished_at?.toISOString() ?? null,
    };
  }

  async list(officialAccountId: string): Promise<MessageTemplate[]> {
    try {
      const rows = await prisma.message_template.findMany({
        where: { official_account_id: officialAccountId, removed_at: null },
        orderBy: [{ name: "asc" }, { language: "asc" }],
      });
      return rows.map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async find(
    officialAccountId: string,
    id: string,
  ): Promise<MessageTemplate | null> {
    try {
      const row = await prisma.message_template.findFirst({
        where: { id, official_account_id: officialAccountId, removed_at: null },
      });
      return row && this.toEntity(row);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async lastSync(officialAccountId: string): Promise<TemplateSyncDTO | null> {
    try {
      const row = await prisma.message_template_sync.findFirst({
        where: { official_account_id: officialAccountId },
        orderBy: { started_at: "desc" },
      });
      return row && this.toSync(row);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async startSync(
    officialAccountId: string,
    now: Date,
  ): Promise<{ id: string; isNew: boolean; sync: TemplateSyncDTO }> {
    const id = randomUUID();
    try {
      // The partial unique index allows only one running. Without a target, the
      // conflict can be with that one.
      const added = await prisma.$executeRaw`
        INSERT INTO message_template_sync
          (id, official_account_id, announced_at, started_at)
        VALUES (${id}, ${officialAccountId}, ${now}, ${now})
        ON CONFLICT DO NOTHING`;
      const row =
        added > 0
          ? await prisma.message_template_sync.findUniqueOrThrow({
              where: { id },
            })
          : // It may have ended just now; then it is still the newest one.
            await prisma.message_template_sync.findFirstOrThrow({
              where: { official_account_id: officialAccountId },
              orderBy: { started_at: "desc" },
            });
      return { id: row.id, isNew: added > 0, sync: this.toSync(row) };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async requestAnotherSync(officialAccountId: string): Promise<boolean> {
    try {
      const { count } = await prisma.message_template_sync.updateMany({
        where: { official_account_id: officialAccountId, status: "RUNNING" },
        data: { run_again: true },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async lastSyncs(
    officialAccountIds: string[],
  ): Promise<Map<string, TemplateSyncDTO>> {
    if (officialAccountIds.length === 0) return new Map();
    try {
      const rows = await prisma.message_template_sync.findMany({
        where: { official_account_id: { in: officialAccountIds } },
        orderBy: [{ official_account_id: "asc" }, { started_at: "desc" }],
        distinct: ["official_account_id"],
      });
      return new Map(
        rows.map((row) => [row.official_account_id, this.toSync(row)]),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listByAccount(
    accountId: string,
    officialAccountId: string | null,
    limit: number,
  ): Promise<MessageTemplate[]> {
    try {
      const rows = await prisma.message_template.findMany({
        where: {
          removed_at: null,
          official_account: { account_id: accountId },
          ...(officialAccountId && { official_account_id: officialAccountId }),
        },
        orderBy: [{ name: "asc" }, { language: "asc" }, { id: "asc" }],
        take: limit,
      });
      return rows.map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async countSends(
    accountId: string,
    since: Date,
    deviceId: string | null,
  ): Promise<Map<string, number>> {
    const ofDevice = deviceId
      ? Prisma.sql`AND device_id = ${deviceId}`
      : Prisma.empty;
    try {
      // `message_template_sends_idx` has every row this reads.
      const rows = await prisma.$queryRaw<
        { template_id: string; sends: number }[]
      >`
        SELECT template_id, count(*)::int AS sends
        FROM message
        WHERE account_id = ${accountId}
          AND template_id IS NOT NULL
          AND created_at >= ${since}
          AND status IS DISTINCT FROM 'FAILED'
          ${ofDevice}
        GROUP BY template_id`;
      return new Map(rows.map((row) => [row.template_id, row.sends]));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findPageToFetch({
    syncId,
    page,
  }: TemplatePageWork): Promise<TemplateSync | null> {
    try {
      const sync = await prisma.message_template_sync.findFirst({
        where: { id: syncId, status: "RUNNING", next_page: page },
      });
      return (
        sync && {
          officialAccountId: sync.official_account_id,
          cursor: sync.next_cursor,
        }
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async savePage(
    { syncId, page }: TemplatePageWork,
    { templates, nextCursor }: MetaTemplatesPage,
    now: Date,
  ): Promise<boolean> {
    try {
      return await prisma.$transaction(
        async (tx) => {
          // The lock makes two jobs of one page take turns: the second one finds
          // that the sync has moved on.
          const [sync] = await tx.$queryRaw<
            {
              official_account_id: string;
              started_at: Date;
              run_again: boolean;
            }[]
          >`
            SELECT official_account_id, started_at, run_again
            FROM message_template_sync
            WHERE id = ${syncId} AND status = 'RUNNING' AND next_page = ${page}
            FOR UPDATE`;
          if (!sync) return false;

          const { official_account_id: accountId } = sync;
          for (const template of templates) {
            await this.upsert(tx, accountId, template, syncId, sync.started_at);
          }
          const isDone = nextCursor === null;
          if (isDone) {
            await tx.message_template.updateMany({
              where: {
                official_account_id: accountId,
                removed_at: null,
                OR: [{ last_sync_id: null }, { last_sync_id: { not: syncId } }],
              },
              data: { removed_at: now },
            });
          }
          await tx.message_template_sync.update({
            where: { id: syncId },
            data: {
              next_page: page + 1,
              next_cursor: nextCursor,
              saved_templates: { increment: templates.length },
              ...(isDone && { status: "DONE", finished_at: now }),
            },
          });
          if (isDone && sync.run_again) await this.next(tx, accountId, now);
          return true;
        },
        { timeout: 30_000 },
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listPendingPages(
    before: Date,
    limit: number,
  ): Promise<{ work: TemplatePageWork; since: Date }[]> {
    try {
      const rows = await prisma.message_template_sync.findMany({
        where: { status: "RUNNING", started_at: { lt: before } },
        orderBy: { started_at: "asc" },
        take: limit,
      });
      return rows.map(({ id, next_page, announced_at }) => ({
        work: { syncId: id, page: next_page },
        since: announced_at,
      }));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async failSync(
    failure: QueueFailure<TemplatePageWork>,
    now: Date,
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        const isNew = await recordDeadLetter(tx, failure);
        if (!isNew || !failure.work) return;
        await this.fail(tx, failure.work.syncId, "unknown_error", now);
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async endSync(syncId: string, reason: string, now: Date): Promise<void> {
    try {
      await prisma.$transaction((tx) => this.fail(tx, syncId, reason, now));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async reopenSync(syncId: string, now: Date): Promise<boolean> {
    try {
      // Not when a newer one has already done its work, or is doing it.
      const changed = await prisma.$executeRaw`
        UPDATE message_template_sync s
        SET status = 'RUNNING', error_reason = NULL, finished_at = NULL,
            announced_at = ${now}
        WHERE s.id = ${syncId}
          AND s.status IN ('RUNNING', 'FAILED')
          AND NOT EXISTS (
            SELECT 1 FROM message_template_sync newer
            WHERE newer.official_account_id = s.official_account_id
              AND newer.started_at > s.started_at)`;
      return changed > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async syncState(syncId: string): Promise<WorkState> {
    try {
      const row = await prisma.message_template_sync.findUnique({
        where: { id: syncId },
        select: { status: true },
      });
      if (!row) return "gone";
      return ({ RUNNING: "pending", DONE: "done", FAILED: "failed" } as const)[
        row.status
      ];
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async applyChange(
    wabaId: string,
    metaTemplateId: string,
    change: TemplateChange,
  ): Promise<void> {
    try {
      await prisma.message_template.updateMany({
        where: {
          meta_template_id: metaTemplateId,
          official_account: { waba_id: wabaId },
        },
        data: {
          ...(change.status !== undefined && { status: change.status }),
          ...(change.quality !== undefined && { quality: change.quality }),
          ...(change.category !== undefined && { category: change.category }),
          ...(change.rejectedReason !== undefined && {
            rejected_reason: change.rejectedReason,
          }),
          changed_at: new Date(),
        },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purgeSyncs(before: Date): Promise<number> {
    try {
      const { count } = await prisma.message_template_sync.deleteMany({
        where: { status: { not: "RUNNING" }, started_at: { lt: before } },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async listStaleInternal(
    due: StaleSyncCutoffs,
    limit: number,
  ): Promise<string[]> {
    try {
      const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT a.id
        FROM whatsapp_official_account a
        LEFT JOIN LATERAL (
          SELECT s.started_at, s.status, s.error_reason, s.finished_at
          FROM message_template_sync s
          WHERE s.official_account_id = a.id
          ORDER BY s.started_at DESC
          LIMIT 1
        ) last ON true
        WHERE EXISTS (
            SELECT 1 FROM device_whatsapp_official d
            WHERE d.official_account_id = a.id
              AND d.status IN ('ACTIVE', 'PENDING_WEBHOOK'))
          AND (
            last.started_at IS NULL
            OR last.started_at < ${due.startedBefore}
            OR (
              last.status = 'FAILED'
              AND last.finished_at < ${due.failedBefore}
              AND NOT (COALESCE(last.error_reason, '') = ANY(${[...due.waitingReasons]}::text[]))))
        ORDER BY last.started_at ASC NULLS FIRST, a.id
        LIMIT ${limit}`;
      return rows.map(({ id }) => id);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  private async fail(
    tx: Prisma.TransactionClient,
    syncId: string,
    reason: string,
    now: Date,
  ): Promise<void> {
    const [failed] = await tx.$queryRaw<
      { official_account_id: string; run_again: boolean }[]
    >`
      UPDATE message_template_sync
      SET status = 'FAILED', error_reason = ${reason}, finished_at = ${now}
      WHERE id = ${syncId} AND status = 'RUNNING'
      RETURNING official_account_id, run_again`;
    if (failed?.run_again) await this.next(tx, failed.official_account_id, now);
  }

  /** The one that was asked for while another was running. The sweep finds it,
   *  as any sync that nobody was told about. */
  private async next(
    tx: Prisma.TransactionClient,
    officialAccountId: string,
    now: Date,
  ): Promise<void> {
    await tx.message_template_sync.create({
      data: {
        official_account_id: officialAccountId,
        announced_at: now,
        started_at: now,
      },
    });
  }

  private async upsert(
    tx: Prisma.TransactionClient,
    officialAccountId: string,
    template: MetaTemplate,
    syncId: string,
    startedAt: Date,
  ): Promise<void> {
    const state = {
      category: template.category,
      status: template.status,
      quality: template.quality,
      rejected_reason: template.rejectedReason,
    };
    const data = {
      name: template.name,
      language: template.language,
      parameter_format: template.parameterFormat,
      components: template.components as Prisma.InputJsonArray,
      last_sync_id: syncId,
      removed_at: null,
    };
    const key = {
      official_account_id: officialAccountId,
      meta_template_id: template.id,
    };
    // In this order: a webhook that comes between the two waits for the first,
    // which locks the row, and then has the last word.
    await tx.message_template.upsert({
      where: { official_account_id_meta_template_id: key },
      create: { ...key, ...data, ...state },
      update: data,
    });
    await tx.message_template.updateMany({
      where: {
        ...key,
        OR: [{ changed_at: null }, { changed_at: { lt: startedAt } }],
      },
      data: state,
    });
  }
}
