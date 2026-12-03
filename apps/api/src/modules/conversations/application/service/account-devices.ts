import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * The devices a dashboard read is filtered by, checked against the account:
 * `undefined` (every device) stays so, and an id the account does not own is
 * not found, never silently dropped. One cached ref per id, not the list: the
 * list carries the status of every device and is never cached.
 */
export async function accountDevices(
  devices: IDevicesRepository,
  accountId: string,
  deviceIds: string[] | undefined,
): Promise<string[] | undefined> {
  if (deviceIds === undefined) return undefined;
  const unique = [...new Set(deviceIds)];
  const refs = await Promise.all(
    unique.map((id) => devices.findRef(accountId, id)),
  );
  if (refs.some((ref) => ref === null)) {
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
  return unique;
}
