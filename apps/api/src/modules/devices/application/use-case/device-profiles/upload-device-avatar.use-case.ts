import { randomUUID } from "node:crypto";
import { inject, injectable } from "tsyringe";
import type { DeviceResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IDeviceProfilesRepository } from "@modules/devices/domain/repository/device-profiles-repository.interface";
import { deviceAvatarKey } from "@modules/devices/domain/value-object/device-profile";
import { BadRequestError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { safeS3DeleteByKey } from "@shared/util/safe-s3-delete";

/** The largest photo the user may upload for a device (2 MB). */
export const MAX_UPLOADED_DEVICE_AVATAR_BYTES = 2 * 1024 * 1024;
/** Only what a browser shows as an image without running anything. */
const UPLOAD_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * "Imagem do dispositivo": the user's own photo for a device of any type. It
 * gets a new key, so its `avatarUrl` changes and no browser shows the old one;
 * the old file is deleted here. From
 * then on a profile refresh never replaces it. Scoped by account (R1). Without
 * a storage the upload fails as the user's own photo does (FILE_UPLOAD_FAILED).
 */
@injectable()
export class UploadDeviceAvatarUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.DeviceProfilesRepository)
    private readonly profiles: IDeviceProfilesRepository,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storage: IStorageProvider,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    file: Express.Multer.File | undefined,
  ): Promise<DeviceResponseDTO> {
    if (!file || file.size < 1) {
      throw new BadRequestError(
        "File is required",
        undefined,
        ErrorCodes.FILE_REQUIRED,
      );
    }
    // The stored ContentType is the VALIDATED type; the key never carries the
    // client-supplied filename (SEC-H6).
    if (!UPLOAD_TYPES.has(file.mimetype)) {
      throw new BadRequestError(
        "Invalid image file type",
        undefined,
        ErrorCodes.FILE_INVALID_TYPE,
      );
    }
    if (file.size > MAX_UPLOADED_DEVICE_AVATAR_BYTES) {
      throw new BadRequestError(
        "The file is too large",
        undefined,
        ErrorCodes.MEDIA_TOO_LARGE,
      );
    }
    if (!(await this.devicesRepository.findAny(accountId, deviceId))) {
      throw notFound();
    }

    const replaced = await this.profiles.findAvatarKey(accountId, deviceId);
    const key = deviceAvatarKey(accountId, deviceId, randomUUID());
    await this.storage.upload(file.buffer, key, file.mimetype);
    const saved = await this.profiles.saveUploadedAvatar(
      accountId,
      deviceId,
      key,
      new Date(),
    );
    if (!saved) {
      // Deleted meanwhile: the file has no row to be found by.
      await safeS3DeleteByKey(key, this.storage, this.logger, {
        accountId,
        deviceId,
      });
      throw notFound();
    }
    // Nothing names the photo it took the place of any more.
    if (replaced !== null) {
      await safeS3DeleteByKey(replaced, this.storage, this.logger, {
        accountId,
        deviceId,
      });
    }
    this.logger.info({ accountId, deviceId }, "device avatar uploaded");

    const device = await this.devicesRepository.findAny(accountId, deviceId);
    if (!device) throw notFound(); // deleted just now
    return device.toJSON();
  }
}

const notFound = (): NotFoundError =>
  new NotFoundError("Device not found", undefined, ErrorCodes.DEVICE_NOT_FOUND);
