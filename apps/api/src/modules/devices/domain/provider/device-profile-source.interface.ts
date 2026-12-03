import type { DeviceType } from "@pingo/shared-types";
import type { AnyDevice } from "../entity/official-device.entity";
import type { FetchedDeviceProfile } from "../value-object/device-profile";

/**
 * Where the device's own profile comes from, one per type of device, each
 * registered by the module of its channel under `DI_TOKENS.DeviceProfileSource`
 * (the devices module cannot import them).
 */
export interface IDeviceProfileSource {
  readonly type: DeviceType;
  /** Null when it cannot be read now (a session that is not connected): the
   *  stored profile stays, and the next connection refreshes it. */
  fetchProfile(device: AnyDevice): Promise<FetchedDeviceProfile | null>;
}
