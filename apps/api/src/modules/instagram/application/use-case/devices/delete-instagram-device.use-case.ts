import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import { deviceRefCacheKey } from "@modules/devices/application/service/device-ref-cache";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { deleteDeviceFiles } from "@shared/util/stored-folders";
import { invalidateCache } from "@shared/util/with-cache";

/** Deletes the device and everything it owns, then asks Meta to stop calling us
 *  about the account. */
@injectable()
export class DeleteInstagramDeviceUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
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
    const { instagramId, token } = await this.instagram.find(
      accountId,
      deviceId,
    );
    await this.accounts.delete(accountId, deviceId);
    await invalidateCache(this.cache, deviceRefCacheKey(deviceId));
    // Its files in the storage go with its rows.
    await deleteDeviceFiles(this.storage, this.logger, accountId, deviceId);
    this.logger.info(
      { accountId, userId, deviceId },
      "Instagram device deleted",
    );
    if (token === null) return;
    try {
      // Somebody may have registered it again by now.
      if (await this.accounts.findByInstagramIdInternal(instagramId)) return;
      await this.graph.unsubscribe({ instagramId, token });
    } catch (error) {
      // The token may not work any more, which must not keep the device here.
      // What Meta still sends about it is ignored.
      this.logger.warn(
        { deviceId, error: error instanceof Error ? error.name : "unknown" },
        "could not end the subscription of an Instagram account",
      );
    }
  }
}
