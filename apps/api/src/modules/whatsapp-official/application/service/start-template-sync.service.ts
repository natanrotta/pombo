import { inject, injectable } from "tsyringe";
import type { TemplateSyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import { TEMPLATE_FETCH_QUEUE } from "@modules/whatsapp-official/domain/value-object/official-queues";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";

/** Starts to import the templates of a WABA, unless it is already being done. */
@injectable()
export class StartTemplateSyncService {
  constructor(
    @inject(DI_TOKENS.MessageTemplatesRepository)
    private readonly templates: IMessageTemplatesRepository,
    @inject(DI_TOKENS.QueueProvider)
    private readonly queues: IQueueProvider,
  ) {}

  async start(officialAccountId: string): Promise<TemplateSyncDTO> {
    const { id, isNew, sync } = await this.templates.startSync(
      officialAccountId,
      new Date(),
    );
    if (isNew) {
      await this.queues.announce(TEMPLATE_FETCH_QUEUE, { syncId: id, page: 0 });
    }
    return sync;
  }
}
