import { randomUUID } from "node:crypto";
import { injectAll, inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeviceProfileSource } from "@modules/devices/domain/provider/device-profile-source.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IDeviceProfilesRepository } from "@modules/devices/domain/repository/device-profiles-repository.interface";
import {
  deviceAvatarKey,
  type DeviceProfileWork,
  type ProfilePhoto,
} from "@modules/devices/domain/value-object/device-profile";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";

/** A profile photo is far smaller: the providers shrink it. */
export const MAX_DEVICE_AVATAR_BYTES = 5 * 1024 * 1024;
/** Only what a browser shows as an image without running anything. */
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const photoType = (photo: ProfilePhoto): string | null => {
  const type = photo.mimeType.split(";")[0]!.trim().toLowerCase();
  return PHOTO_TYPES.has(type) && photo.data.length <= MAX_DEVICE_AVATAR_BYTES
    ? type
    : null;
};

/**
 * The job of `device-profile-refresh`: reads the device's own profile from the
 * provider of its type and saves it. A new photo gets a new key, and the file
 * it took the place of is deleted here. No photo, or one
 * that is not an image, clears it. A photo the user uploaded is kept, and so is
 * the photo without a storage; the rest is saved.
 */
@injectable()
export class RefreshDeviceProfileUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.DeviceProfilesRepository)
    private readonly profiles: IDeviceProfilesRepository,
    @injectAll(DI_TOKENS.DeviceProfileSource)
    private readonly sources: IDeviceProfileSource[],
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
  ) {}

  async execute({ deviceId }: DeviceProfileWork): Promise<void> {
    const device = await this.devicesRepository.findByIdInternal(deviceId);
    if (!device) return;
    const source = this.sources.find(({ type }) => type === device.type);
    const fetched = source ? await source.fetchProfile(device) : null;
    const now = new Date();
    if (!fetched) {
      await this.profiles.saveInternal(deviceId, null, now);
      return;
    }

    let avatarKey: string | null | undefined;
    if (device.profile.avatarUploadedAt || !this.storage.isConfigured()) {
      avatarKey = undefined;
    } else {
      const type = fetched.photo && photoType(fetched.photo);
      if (fetched.photo && type) {
        avatarKey = deviceAvatarKey(device.accountId, deviceId, randomUUID());
        await this.storage.upload(fetched.photo.data, avatarKey, type);
      } else {
        avatarKey = null;
      }
    }

    const saved = await this.profiles.saveInternal(
      deviceId,
      {
        name: fetched.name,
        about: fetched.about,
        handle: fetched.handle,
        avatarKey,
      },
      now,
    );
    // The device went away, or the user uploaded a photo meanwhile: this one
    // has no row to be found by.
    if (!saved && avatarKey) await this.storage.delete(avatarKey);
    // Saved: nothing names the photo it had before any more. A file that
    // stays is only unreachable, so a failure here is not the job's.
    const replaced = device.profile.avatarKey;
    if (saved && avatarKey !== undefined && replaced) {
      await this.storage.delete(replaced).catch(() => undefined);
    }
  }
}
