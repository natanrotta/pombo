import { inject, injectable } from "tsyringe";
import type { TemplateSyncDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import { StartTemplateSyncService } from "@modules/whatsapp-official/application/service/start-template-sync.service";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { summarizeSyncs } from "@modules/whatsapp-official/domain/value-object/template-sync-summary";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Imports the templates again, because somebody asked: of the WABA of one
 *  device, or of every one of the account. An import that is running is the
 *  answer, and no other starts. Null without an official device. */
@injectable()
export class SyncAccountTemplatesUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.StartTemplateSyncService)
    private readonly sync: StartTemplateSyncService,
  ) {}

  async execute(
    accountId: string,
    deviceId: string | null,
  ): Promise<TemplateSyncDTO | null> {
    this.official.assertEnabled();
    let wabas = await this.accounts.listAccounts(accountId);
    if (deviceId !== null) {
      wabas = wabas.filter((waba) => waba.deviceIds.includes(deviceId));
      if (wabas.length === 0) {
        throw new NotFoundError(
          "Device not found",
          undefined,
          ErrorCodes.DEVICE_NOT_FOUND,
        );
      }
    }
    // One at a time: an account has a few WABAs, and each start is one write.
    const started: TemplateSyncDTO[] = [];
    for (const waba of wabas) {
      started.push(await this.sync.start(waba.officialAccountId));
    }
    return summarizeSyncs(started);
  }
}
