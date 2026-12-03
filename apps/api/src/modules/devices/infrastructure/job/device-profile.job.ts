import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { RefreshDeviceProfileUseCase } from "@modules/devices/application/use-case/device-profiles";
import type { IDeviceProfilesRepository } from "@modules/devices/domain/repository/device-profiles-repository.interface";
import {
  DEVICE_PROFILE_REFRESH_QUEUE,
  type DeviceProfileWork,
} from "@modules/devices/domain/value-object/device-profile";
import type {
  IQueueProvider,
  WorkSource,
} from "@shared/provider/queue-provider.interface";

/** A refresh takes seconds: one that was told and did not end by then is
 *  told again. */
const OVERDUE_MS = 5 * 60 * 1000;

/** Every type of device: the sweep also finds the ones that just connected. */
export function registerDeviceProfileQueue(queues: IQueueProvider): void {
  const profiles = container.resolve<IDeviceProfilesRepository>(
    DI_TOKENS.DeviceProfilesRepository,
  );
  const source: WorkSource<DeviceProfileWork> = {
    claimPending: async (now, limit) =>
      (
        await profiles.claimPendingInternal(
          new Date(now.getTime() - OVERDUE_MS),
          now,
          limit,
        )
      ).map(({ deviceId, since }) => ({ data: { deviceId }, since })),
    fail: (failure) => profiles.failInternal(failure),
    reopen: ({ deviceId }) => profiles.reopenInternal(deviceId, new Date()),
    stateOf: ({ deviceId }) => profiles.stateInternal(deviceId),
  };
  queues.register(
    DEVICE_PROFILE_REFRESH_QUEUE,
    ({ data }) => container.resolve(RefreshDeviceProfileUseCase).execute(data),
    source,
  );
}
