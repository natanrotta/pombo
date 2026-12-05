import { inject, injectable } from "tsyringe";
import type { TemplateSyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type {
  IMetaCloudApi,
  MetaTemplate,
  MetaTemplatesPage,
} from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** Far past what a WABA has (Meta's limit is in the hundreds, 100 a page):
 *  a cursor that never ends must not hold the request forever. */
export const MAX_TEMPLATE_PAGES = 50;

/**
 * Imports every template of a WABA from Meta, page after page, and saves them
 * at once (`saveImport`): an import that stops halfway saves nothing. It runs
 * in the request that asks for it, or in the background after a webhook of
 * Meta. In this process one import runs at a time per WABA: who asks while
 * one runs gets that one. Nothing is tried again by itself: a refusal of Meta
 * is saved as the import's result (`failImport`), for who asked to see.
 */
@injectable()
export class TemplateImportService {
  private readonly running = new Map<string, Promise<TemplateSyncDTO | null>>();
  /** A webhook came while an import ran, which may have read before it. */
  private readonly again = new Set<string>();

  constructor(
    @inject(DI_TOKENS.MessageTemplatesRepository)
    private readonly templates: IMessageTemplatesRepository,
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  /** The finished import; null when the WABA is gone. An error that is not
   *  Meta's (the database) is thrown. */
  import(officialAccountId: string): Promise<TemplateSyncDTO | null> {
    const current = this.running.get(officialAccountId);
    if (current) return current;
    const run = this.run(officialAccountId).finally(() => {
      this.running.delete(officialAccountId);
      if (this.again.delete(officialAccountId))
        this.importLater(officialAccountId);
    });
    this.running.set(officialAccountId, run);
    return run;
  }

  /** After a webhook: in the background, never failing the caller. One that
   *  runs now is followed by another, which sees the change. */
  importLater(officialAccountId: string): void {
    if (this.running.has(officialAccountId)) {
      this.again.add(officialAccountId);
      return;
    }
    void this.import(officialAccountId).catch((error: unknown) => {
      this.logger.error(
        {
          officialAccountId,
          error: error instanceof Error ? error.name : "unknown",
        },
        "Could not import the templates",
      );
    });
  }

  private async run(
    officialAccountId: string,
  ): Promise<TemplateSyncDTO | null> {
    const credentials =
      await this.accounts.findAccountCredentialsInternal(officialAccountId);
    if (!credentials) return null; // deleted just now, with its templates
    const startedAt = new Date();
    const fetched: MetaTemplate[] = [];
    let cursor: string | null = null;
    try {
      for (let page = 0; page < MAX_TEMPLATE_PAGES; page++) {
        const current: string | null = cursor;
        const { templates, nextCursor }: MetaTemplatesPage =
          await this.official.call(credentials, (token) =>
            this.meta.listTemplates(token, credentials.wabaId, current),
          );
        fetched.push(...templates);
        cursor = nextCursor;
        if (cursor === null) break;
      }
    } catch (error) {
      if (!(error instanceof MetaApiError)) throw error;
      return this.templates.failImport(
        officialAccountId,
        error.reason,
        new Date(),
      );
    }
    if (cursor !== null) {
      // Never saves a part as if it were all: what it missed would be removed.
      return this.templates.failImport(
        officialAccountId,
        "unknown_error",
        new Date(),
      );
    }
    return this.templates.saveImport(
      officialAccountId,
      fetched,
      startedAt,
      new Date(),
    );
  }
}
