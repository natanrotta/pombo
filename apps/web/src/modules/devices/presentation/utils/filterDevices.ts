import type { Device } from "@/modules/devices/domain/entities/Device";
import {
  devicePhase,
  type DevicePhase,
} from "@/modules/devices/presentation/utils/deviceCapabilities";

export type DeviceFilter = "all" | DevicePhase;

export interface DeviceStats {
  total: number;
  online: number;
  /** Includes the ones that are almost there. */
  notOnline: number;
}

export function countDevices(devices: Device[]): DeviceStats {
  const online = devices.filter(
    (device) => devicePhase(device) === "online",
  ).length;
  return { total: devices.length, online, notOnline: devices.length - online };
}

/** By name or number, and by state. */
export function filterDevices(
  devices: Device[],
  search: string,
  filter: DeviceFilter,
): Device[] {
  const query = search.trim().toLowerCase();
  return devices.filter(
    (device) =>
      (device.name.toLowerCase().includes(query) ||
        (device.identifier ?? "").includes(query)) &&
      (filter === "all" || devicePhase(device) === filter),
  );
}
