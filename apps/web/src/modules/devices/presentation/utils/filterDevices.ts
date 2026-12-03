import { DEVICE_TYPES } from "@pingo/shared-types";
import type {
  Device,
  DeviceType,
} from "@/modules/devices/domain/entities/Device";
import { devicePhase } from "@/modules/devices/presentation/utils/deviceCapabilities";
import { deviceHandle } from "@/modules/devices/presentation/utils/deviceDisplay";

export type DeviceChannelFilter = "all" | DeviceType;
/** Connected is online; everything else, pairing included, is not. */
export type DeviceStatusFilter = "all" | "connected" | "disconnected";

export interface DeviceFilters {
  search: string;
  channel: DeviceChannelFilter;
  status: DeviceStatusFilter;
}

export const NO_DEVICE_FILTERS: DeviceFilters = {
  search: "",
  channel: "all",
  status: "all",
};

const digits = (value: string) => value.replace(/\D/g, "");

/** The search finds a name, a number (typed with or without its punctuation)
 *  or an @account. */
function matchesSearch(device: Device, search: string): boolean {
  const query = search.trim().toLowerCase();
  if (!query) return true;
  const handle = deviceHandle(device)?.toLowerCase() ?? "";
  if (device.name.toLowerCase().includes(query) || handle.includes(query)) {
    return true;
  }
  const queryDigits = digits(query);
  return (
    queryDigits.length > 0 &&
    digits(`${handle} ${device.identifier ?? ""}`).includes(queryDigits)
  );
}

/** The search, the channel and the status, all at once. */
export function filterDevices(
  devices: Device[],
  { search, channel, status }: DeviceFilters,
): Device[] {
  return devices.filter(
    (device) =>
      (channel === "all" || device.type === channel) &&
      (status === "all" ||
        (devicePhase(device) === "online") === (status === "connected")) &&
      matchesSearch(device, search),
  );
}

export interface DeviceGroup {
  type: DeviceType;
  devices: Device[];
}

/** One group per type, in the order of the types, without the empty ones. */
export function groupDevicesByType(devices: Device[]): DeviceGroup[] {
  return DEVICE_TYPES.map((type) => ({
    type,
    devices: devices.filter((device) => device.type === type),
  })).filter((group) => group.devices.length > 0);
}
