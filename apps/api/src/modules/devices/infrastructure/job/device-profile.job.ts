import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { logger } from "@core/http/logger";
import { RefreshDeviceProfileUseCase } from "@modules/devices/application/use-case/device-profiles";
import type { IDeviceProfilesRepository } from "@modules/devices/domain/repository/device-profiles-repository.interface";

/** How often the loop looks for refreshes that are due. */
export const DEVICE_PROFILE_INTERVAL_MS = 5_000;
/** A refresh takes seconds: one that a process took and did not end by then
 *  (the process died) is taken again. */
export const DEVICE_PROFILE_LEASE_MS = 5 * 60 * 1000;
/** Refreshes per round, in each process. */
export const DEVICE_PROFILE_BATCH = 2;

/**
 * The device-profile loop: the refreshes that a person asked for, and the
 * devices that connected after their last one, of every type. The state is
 * the device row: several processes never take the same one (SKIP LOCKED),
 * and a restart continues where it stopped. A refresh that fails ends with the
 * old profile in place, and is not tried again by itself.
 */
export async function runDeviceProfiles(): Promise<void> {
  const profiles = container.resolve<IDeviceProfilesRepository>(
    DI_TOKENS.DeviceProfilesRepository,
  );
  const now = new Date();
  const claimed = await profiles.claimPendingInternal(
    new Date(now.getTime() - DEVICE_PROFILE_LEASE_MS),
    now,
    DEVICE_PROFILE_BATCH,
  );
  for (const { deviceId } of claimed) {
    try {
      await container
        .resolve(RefreshDeviceProfileUseCase)
        .execute({ deviceId });
    } catch (error) {
      await profiles.endInternal(deviceId, new Date());
      logger.warn(
        { deviceId, error: error instanceof Error ? error.name : "unknown" },
        "the profile of a device was not refreshed",
      );
    }
  }
}
