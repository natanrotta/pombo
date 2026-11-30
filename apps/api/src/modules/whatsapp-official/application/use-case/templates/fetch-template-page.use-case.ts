import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import {
  TEMPLATE_FETCH_QUEUE,
  type TemplatePageWork,
} from "@modules/whatsapp-official/domain/value-object/official-queues";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";

/** Fetches one page of templates, saves it and asks for the next one. If this
 *  stops in between, the sweep asks for the page that the sync is waiting for. */
@injectable()
export class FetchTemplatePageUseCase {
  constructor(
    @inject(DI_TOKENS.MessageTemplatesRepository)
    private readonly templates: IMessageTemplatesRepository,
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.QueueProvider)
    private readonly queues: IQueueProvider,
  ) {}

  async execute(work: TemplatePageWork): Promise<void> {
    const sync = await this.templates.findPageToFetch(work);
    if (!sync) return;
    const credentials = await this.accounts.findAccountCredentialsInternal(
      sync.officialAccountId,
    );
    if (!credentials) return; // deleted just now, and the import with it

    try {
      const page = await this.official.call(credentials, (token) =>
        this.meta.listTemplates(token, credentials.wabaId, sync.cursor),
      );
      const isSaved = await this.templates.savePage(work, page, new Date());
      if (!isSaved || page.nextCursor === null) return;
      await this.queues.announce(TEMPLATE_FETCH_QUEUE, {
        syncId: work.syncId,
        page: work.page + 1,
      });
    } catch (error) {
      // Trying again would not change Meta's answer, and whoever asked sees why.
      if (!(error instanceof MetaApiError) || error.canRetry) throw error;
      await this.templates.endSync(work.syncId, error.reason, new Date());
    }
  }
}
