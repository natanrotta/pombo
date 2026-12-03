import type { DeviceType } from "@pingo/shared-types";

/**
 * What never changes on a device once it exists: its id, its account and its
 * type. It is what most dashboard and API reads need to scope their queries,
 * and the only shape of a device that is cached (`CachedDevicesRepository`):
 * the session status is written by the connector at any moment, so a cached
 * one would be stale.
 */
export interface DeviceRef {
  id: string;
  accountId: string;
  type: DeviceType;
}
