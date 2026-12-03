import { inject, injectable } from "tsyringe";
import { META_ERROR_REASONS, metaErrorRule } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** How old the newest import of a WABA gets before another one starts. */
export const TEMPLATE_AUTO_SYNC_EVERY_MS = 6 * 60 * 60 * 1000;
/** How long after a failed import another one starts: Meta was busy, or out
 *  for a while. */
export const TEMPLATE_AUTO_SYNC_RETRY_MS = 30 * 60 * 1000;
/** Failures that another try soon would only repeat (a revoked token, a
 *  blocked account): they wait as long as a done import. */
export const TEMPLATE_AUTO_SYNC_WAITING_REASONS = META_ERROR_REASONS.filter(
  (reason) => metaErrorRule(reason).device !== undefined,
);
/** WABAs per run. Their pages go through `TEMPLATE_FETCH_QUEUE`, whose limiter
 *  bounds the calls to Meta of every worker together. */
export const TEMPLATE_AUTO_SYNC_BATCH = 20;

/**
 * Imports again the templates of the WABAs that were not imported for a while,
 * the oldest first, so what changed at Meta without a webhook (an edit, a new
 * one) shows up by itself. Only WABAs with a device that works. An import that
 * failed is tried again after `TEMPLATE_AUTO_SYNC_RETRY_MS`, or after the full
 * wait when the reason is one of `TEMPLATE_AUTO_SYNC_WAITING_REASONS`. One WABA
 * that cannot start does not stop the others, and is picked up by a later run.
 */
@injectable()
export class AutoSyncTemplatesUseCase {
  constructor(
    @inject(DI_TOKENS.MessageTemplatesRepository)
    private readonly templates: IMessageTemplatesRepository,
    @inject(DI_TOKENS.StartTemplateSyncService)
    private readonly sync: StartTemplateSyncService,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  /** How many imports it started. */
  async execute(now = new Date()): Promise<number> {
    if (!this.config.WHATSAPP_OFFICIAL_ENABLED) return 0;
    const stale = await this.templates.listStaleInternal(
      {
        startedBefore: new Date(now.getTime() - TEMPLATE_AUTO_SYNC_EVERY_MS),
        failedBefore: new Date(now.getTime() - TEMPLATE_AUTO_SYNC_RETRY_MS),
        waitingReasons: TEMPLATE_AUTO_SYNC_WAITING_REASONS,
      },
      TEMPLATE_AUTO_SYNC_BATCH,
    );
    let started = 0;
    for (const officialAccountId of stale) {
      try {
        await this.sync.start(officialAccountId);
        started++;
      } catch (error) {
        this.logger.error(
          {
            officialAccountId,
            error: error instanceof Error ? error.message : String(error),
          },
          "Could not start the import of the templates",
        );
      }
    }
    return started;
  }
}
