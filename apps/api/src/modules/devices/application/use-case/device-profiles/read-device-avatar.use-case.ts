import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeviceProfilesRepository } from "@modules/devices/domain/repository/device-profiles-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { cachedInlineUrl } from "@shared/util/cached-inline-url";

/** A link to the photo lives this long: enough for an <img> to load it. */
const AVATAR_LINK_SECONDS = 300;

/** A link of the storage to the device's own photo, which expires in
 *  minutes, so an <img> can point to `/devices/:id/avatar`. The same link is
 *  reused while it has time left, so the browser keeps the image. */
@injectable()
export class ReadDeviceAvatarUseCase {
  constructor(
    @inject(DI_TOKENS.DeviceProfilesRepository)
    private readonly profiles: IDeviceProfilesRepository,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
    @inject(DI_TOKENS.CacheProvider)
    private readonly cache: ICacheProvider,
  ) {}

  async execute(accountId: string, deviceId: string): Promise<string> {
    const key = await this.profiles.findAvatarKey(accountId, deviceId);
    if (!key || !this.storage.isConfigured()) {
      throw new NotFoundError(
        "The device has no photo",
        undefined,
        ErrorCodes.MEDIA_NOT_FOUND,
      );
    }
    return cachedInlineUrl(this.cache, this.storage, key, AVATAR_LINK_SECONDS);
  }
}
