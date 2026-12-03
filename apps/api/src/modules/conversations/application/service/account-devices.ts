import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * The devices a dashboard read is filtered by, checked against the account:
 * `undefined` (every device) stays so, and an id the account does not own is
 * not found, never silently dropped.
 */
export async function accountDevices(
  devices: IDevicesRepository,
  accountId: string,
  deviceIds: string[] | undefined,
): Promise<string[] | undefined> {
  if (deviceIds === undefined) return undefined;
  const owned = new Set(
    (await devices.list(accountId)).map((device) => device.id),
  );
  if (!deviceIds.every((id) => owned.has(id))) {
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
  return [...new Set(deviceIds)];
}
