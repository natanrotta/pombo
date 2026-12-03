import { PHONE_SILENT_DAYS, TOKEN_EXPIRING_DAYS } from "@pingo/shared-types";
import type {
  Device,
  MetaDevice,
  WhatsAppDevice,
} from "@/modules/devices/domain/entities/Device";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DeviceAlert {
  /** A key under `alerts` in the `devices` namespace. */
  key:
    | "LOGGED_OUT"
    | "REPLACED"
    | "TEMP_BANNED"
    | "BANNED"
    | "CLIENT_OUTDATED"
    | "NEEDS_OPERATOR"
    | "CREDENTIALS_INVALID"
    | "BLOCKED"
    | "instagramCredentials"
    | "instagramBlocked"
    | "tokenExpiring"
    | "passkey"
    | "outreachPaused"
    | "phoneSilent";
  tone: "error" | "warning";
  /** When it ends (or, for the phone, when it was last seen; for a token, when
   *  it expires). */
  at: string | null;
  /** The reason that Meta gave, when there is one. */
  reason?: string | null;
}

/** WhatsApp says when a temporary ban ends, and trying before can extend it.
 *  The connector also refuses to. */
export function mustWaitToConnect(
  device: WhatsAppDevice,
  now: number,
): boolean {
  return (
    device.status === "TEMP_BANNED" &&
    device.resumeAt !== null &&
    Date.parse(device.resumeAt) > now
  );
}

/** What needs the owner's attention on a device, the most serious first. */
export const deviceAlerts = (device: Device, now: number): DeviceAlert[] =>
  device.type === "WHATSAPP"
    ? whatsAppAlerts(device, now)
    : metaAlerts(device, now);

/** An account of Instagram is not a number: the same states, its own texts. */
const INSTAGRAM_KEYS = {
  CREDENTIALS_INVALID: "instagramCredentials",
  BLOCKED: "instagramBlocked",
} as const;

/** The token still works and is close to its end: Pingo tries to renew it every night,
 *  so Meta gave no new one. One that Meta already refuses is told by itself. */
export const isTokenExpiring = (
  { status, tokenExpiresAt }: Pick<MetaDevice, "status" | "tokenExpiresAt">,
  now: number,
): boolean =>
  status !== "CREDENTIALS_INVALID" &&
  tokenExpiresAt !== null &&
  Date.parse(tokenExpiresAt) - now <= TOKEN_EXPIRING_DAYS * DAY_MS;

function metaAlerts(device: MetaDevice, now: number): DeviceAlert[] {
  const { type, status, statusReason, tokenExpiresAt } = device;
  const alerts: DeviceAlert[] = [];
  if (status === "CREDENTIALS_INVALID" || status === "BLOCKED") {
    const key = type === "INSTAGRAM" ? INSTAGRAM_KEYS[status] : status;
    alerts.push({ key, tone: "error", at: null, reason: statusReason });
  }
  if (isTokenExpiring(device, now)) {
    alerts.push({ key: "tokenExpiring", tone: "warning", at: tokenExpiresAt });
  }
  return alerts;
}

function whatsAppAlerts(device: WhatsAppDevice, now: number): DeviceAlert[] {
  const alerts: DeviceAlert[] = [];

  switch (device.status) {
    case "BANNED":
    case "LOGGED_OUT":
    case "REPLACED":
      alerts.push({ key: device.status, tone: "error", at: null });
      break;
    case "TEMP_BANNED":
      alerts.push({ key: device.status, tone: "error", at: device.resumeAt });
      break;
    case "CLIENT_OUTDATED":
      alerts.push({ key: device.status, tone: "warning", at: null });
      break;
    case "NEEDS_OPERATOR":
      alerts.push({
        key:
          device.statusReason === "passkey_required"
            ? "passkey"
            : "NEEDS_OPERATOR",
        tone: "warning",
        at: null,
      });
      break;
    default:
      break;
  }

  const { outreachPausedUntil, phoneLastSeenAt } = device;
  if (outreachPausedUntil && Date.parse(outreachPausedUntil) > now) {
    alerts.push({
      key: "outreachPaused",
      tone: "warning",
      at: outreachPausedUntil,
    });
  }
  if (
    device.status === "CONNECTED" &&
    phoneLastSeenAt &&
    now - Date.parse(phoneLastSeenAt) > PHONE_SILENT_DAYS * DAY_MS
  ) {
    alerts.push({ key: "phoneSilent", tone: "warning", at: phoneLastSeenAt });
  }
  return alerts;
}
