import { inject, injectable } from "tsyringe";
import type { TemplateSyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";

/** Imports the templates again, because somebody asked. */
@injectable()
export class SyncTemplatesUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.StartTemplateSyncService)
    private readonly sync: StartTemplateSyncService,
  ) {}

  async execute(accountId: string, deviceId: string): Promise<TemplateSyncDTO> {
    const { officialAccountId } = await this.official.credentials(
      accountId,
      deviceId,
    );
    return this.sync.start(officialAccountId);
  }
}
