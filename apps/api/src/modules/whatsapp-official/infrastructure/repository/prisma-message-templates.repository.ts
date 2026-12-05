import { injectable } from "tsyringe";
import type { TemplateSyncDTO } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma } from "@generated/prisma/client";
import type { message_template as PrismaTemplate } from "@generated/prisma/client";
import { MessageTemplate } from "@modules/whatsapp-official/domain/entity/message-template.entity";
import type { MetaTemplate } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type {
  IMessageTemplatesRepository,
  TemplateChange,
} from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";

/** The columns of the last import, on the WABA. */
const SYNC_COLUMNS = {
  templates_synced_at: true,
  templates_saved: true,
  templates_sync_error: true,
} as const;

const toSync = (row: {
  templates_synced_at: Date | null;
  templates_saved: number;
  templates_sync_error: string | null;
}): TemplateSyncDTO | null => {
  if (!row.templates_synced_at) return null;
  const at = row.templates_synced_at.toISOString();
  return {
    status: row.templates_sync_error === null ? "DONE" : "FAILED",
    savedTemplates: row.templates_saved,
    errorReason: row.templates_sync_error,
    startedAt: at,
    finishedAt: at,
  };
};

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
      const row = await prisma.whatsapp_official_account.findUnique({
        where: { id: officialAccountId },
        select: SYNC_COLUMNS,
      });
      return row && toSync(row);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async lastSyncs(
    officialAccountIds: string[],
  ): Promise<Map<string, TemplateSyncDTO>> {
    if (officialAccountIds.length === 0) return new Map();
    try {
      const rows = await prisma.whatsapp_official_account.findMany({
        where: { id: { in: officialAccountIds } },
        select: { id: true, ...SYNC_COLUMNS },
      });
      const syncs = new Map<string, TemplateSyncDTO>();
      for (const row of rows) {
        const sync = toSync(row);
        if (sync) syncs.set(row.id, sync);
      }
      return syncs;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveImport(
    officialAccountId: string,
    templates: MetaTemplate[],
    startedAt: Date,
    now: Date,
  ): Promise<TemplateSyncDTO | null> {
    try {
      return await prisma.$transaction(
        async (tx) => {
          // The WABA's row first: two imports of it take turns here, and the
          // second one, whole as well, has the last word.
          const [account] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM whatsapp_official_account
            WHERE id = ${officialAccountId}
            FOR UPDATE`;
          if (!account) return null;
          for (const template of templates) {
            await this.upsert(tx, officialAccountId, template, startedAt);
          }
          // What Meta no longer has. One that a webhook changed, or a newer
          // import read, after this import started is newer than what it read.
          await tx.message_template.updateMany({
            where: {
              official_account_id: officialAccountId,
              removed_at: null,
              meta_template_id: { notIn: templates.map(({ id }) => id) },
              AND: [
                {
                  OR: [{ changed_at: null }, { changed_at: { lt: startedAt } }],
                },
                {
                  OR: [
                    { imported_at: null },
                    { imported_at: { lte: startedAt } },
                  ],
                },
              ],
            },
            data: { removed_at: now },
          });
          const row = await tx.whatsapp_official_account.update({
            where: { id: officialAccountId },
            data: {
              templates_synced_at: now,
              templates_saved: templates.length,
              templates_sync_error: null,
            },
            select: SYNC_COLUMNS,
          });
          return toSync(row);
        },
        { timeout: 30_000 },
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async failImport(
    officialAccountId: string,
    reason: string,
    now: Date,
  ): Promise<TemplateSyncDTO | null> {
    try {
      const [row] = await prisma.whatsapp_official_account.updateManyAndReturn({
        where: { id: officialAccountId },
        data: {
          templates_synced_at: now,
          templates_saved: 0,
          templates_sync_error: reason,
        },
        select: SYNC_COLUMNS,
      });
      return row ? toSync(row) : null;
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

  private async upsert(
    tx: Prisma.TransactionClient,
    officialAccountId: string,
    template: MetaTemplate,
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
      removed_at: null,
    };
    const key = {
      official_account_id: officialAccountId,
      meta_template_id: template.id,
    };
    await tx.message_template.createMany({
      data: [{ ...key, ...data, ...state, imported_at: startedAt }],
      skipDuplicates: true,
    });
    // In this order: a webhook that comes between the two waits for the first,
    // which locks the row, and then has the last word.
    await tx.message_template.updateMany({ where: key, data });
    // When it was read, for the removal of a newer import saved before.
    await tx.message_template.updateMany({
      where: {
        ...key,
        OR: [{ imported_at: null }, { imported_at: { lt: startedAt } }],
      },
      data: { imported_at: startedAt },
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
