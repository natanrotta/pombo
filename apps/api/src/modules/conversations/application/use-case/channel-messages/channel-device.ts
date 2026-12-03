import type { DeviceType } from "@pingo/shared-types";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** A device of the account, of any type; `DEVICE_NOT_FOUND` otherwise. */
export async function channelDevice(
  devices: IDevicesRepository,
  accountId: string,
  deviceId: string,
): Promise<{ accountId: string; id: string; type: DeviceType }> {
  const device = await devices.findRef(accountId, deviceId);
  if (!device) {
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
  return { accountId, id: device.id, type: device.type };
}
