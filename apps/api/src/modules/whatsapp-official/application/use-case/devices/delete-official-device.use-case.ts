import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { deviceRefCacheKey } from "@modules/devices/application/service/device-ref-cache";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { deleteDeviceFiles } from "@shared/util/stored-folders";
import { invalidateCache } from "@shared/util/with-cache";

/** Deletes the device and everything it owns. With the last one of its WABA,
 *  Meta stops calling us about it. */
@injectable()
export class DeleteOfficialDeviceUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
    @inject(DI_TOKENS.CacheProvider)
    private readonly cache: ICacheProvider,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
  ) {}

  async execute(
    accountId: string,
    userId: string,
    deviceId: string,
  ): Promise<void> {
    const { token, wabaId } = await this.official.find(accountId, deviceId);
    const isLast = await this.accounts.delete(accountId, deviceId);
    await invalidateCache(this.cache, deviceRefCacheKey(deviceId));
    // Its files in the storage go with its rows.
    await deleteDeviceFiles(this.storage, this.logger, accountId, deviceId);
    this.logger.info(
      { accountId, userId, deviceId },
      "official device deleted",
    );
    if (!isLast || token === null) return;
    try {
      // Somebody may have registered it again by now.
      if ((await this.accounts.findAccountByWabaInternal(wabaId)) !== null) {
        return;
      }
      await this.meta.unsubscribe(token, wabaId);
      await this.restore(wabaId);
    } catch (error) {
      // The token may not work any more, which must not keep the device here.
      // What Meta still sends about it is ignored.
      this.logger.warn(
        { deviceId, error: error instanceof Error ? error.name : "unknown" },
        "could not update the subscription of a WhatsApp account",
      );
    }
  }

  /** Somebody may also have registered it during that call, which then undid
   *  their subscription. Whoever comes after this look subscribes by themselves. */
  private async restore(wabaId: string): Promise<void> {
    const id = await this.accounts.findAccountByWabaInternal(wabaId);
    const credentials =
      id && (await this.accounts.findAccountCredentialsInternal(id));
    if (!credentials || credentials.token === null) return;
    await this.meta.subscribe(credentials.token, wabaId);
  }
}
