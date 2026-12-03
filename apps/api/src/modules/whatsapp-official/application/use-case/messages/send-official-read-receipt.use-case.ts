import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { ReadReceiptTarget } from "@modules/conversations/domain/provider/channel.interface";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";

/** The blue ticks of what Pingo read (`chat-read-receipt`). Meta marks the
 *  messages before the newest one too, so one call is enough. */
@injectable()
export class SendOfficialReadReceiptUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
  ) {}

  async execute({ deviceId, messages }: ReadReceiptTarget): Promise<void> {
    const [newest] = messages;
    if (!newest) return;
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials) return; // deleted meanwhile
    await this.official.call(credentials, (token) =>
      this.meta.markRead(token, credentials.phoneNumberId, newest.waMessageId),
    );
  }
}
