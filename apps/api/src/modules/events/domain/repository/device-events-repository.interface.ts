import type { DeviceEventPayloads, DeviceEventType } from "@pingo/shared-types";

export type DeviceEvent = {
  [T in DeviceEventType]: {
    deviceId: string;
    seq: number;
    type: T;
    payload: DeviceEventPayloads[T];
    createdAt: Date;
  };
}[DeviceEventType];

export interface EventRange {
  /** The oldest event still stored; null when there is none. */
  firstSeq: number | null;
  /** The last event ever written, even if it was purged. 0 when there was none. */
  lastSeq: number;
}

/**
 * The per-device log, written by the connector and by `appendDeviceEvent`. `seq` has no gaps and
 * follows the commit order, so reading past a cursor never skips an event.
 *
 * The tenant is the device: the CALLER must have resolved `deviceId` with
 * `IDevicesRepository.findById(accountId, deviceId)`, except on the
 * system-triggered methods.
 */
export interface IDeviceEventsRepository {
  getRange(deviceId: string): Promise<EventRange>;
  /** Oldest first. */
  listAfter(
    deviceId: string,
    seq: number,
    limit: number,
  ): Promise<DeviceEvent[]>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  purge(before: Date): Promise<number>;
}
