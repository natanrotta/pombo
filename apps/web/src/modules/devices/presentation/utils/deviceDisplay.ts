import { formatPhoneDisplay } from "@/shared/utils/phone";
import type { Device } from "@/modules/devices/domain/entities/Device";
import { devicePhase } from "@/modules/devices/presentation/utils/deviceCapabilities";

/** The number or the account, as people know it. `null` while a WhatsApp
 *  number is not paired yet. */
export function deviceHandle(device: Device): string | null {
  switch (device.type) {
    case "WHATSAPP":
      return device.identifier ? formatPhoneDisplay(device.identifier) : null;
    case "WHATSAPP_OFFICIAL":
      return device.displayPhoneNumber;
    case "INSTAGRAM":
      return `@${device.username}`;
  }
}

/** A WhatsApp number with a saved pairing: it reconnects by itself, with
 *  nothing to scan. The number stays on the device after the pairing is gone
 *  (logged out). */
export function isPaired(device: Device): boolean {
  return (
    device.type === "WHATSAPP" &&
    device.identifier !== null &&
    device.status !== "LOGGED_OUT"
  );
}

/** When it went online, while it still is. `null` otherwise. */
export function connectedSince(device: Device): string | null {
  if (devicePhase(device) !== "online") return null;
  return device.type === "WHATSAPP"
    ? (device.lastConnectedAt ?? device.statusChangedAt)
    : device.statusChangedAt;
}

/** Up to two letters of the name: "Cuidda Web" → "CW", "@loja.sp" → "LS". */
export function deviceInitials(name: string): string {
  return name
    .replace(/[@._-]/g, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("")
    .toUpperCase();
}
