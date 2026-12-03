import {
  type InstagramDeviceDTO,
  type OfficialDeviceDTO,
  PHONE_SILENT_DAYS,
  TOKEN_EXPIRING_DAYS,
  type WhatsAppDeviceDTO,
} from "@pingo/shared-types";

/** What the operator is told about. */
export const PROBLEM_KINDS = [
  "banned",
  "temp_banned",
  "logged_out",
  "replaced",
  "client_outdated",
  "needs_operator",
  "unstable",
  "disconnected",
  "phone_silent",
  "outreach_paused",
  "official_credentials",
  "official_blocked",
  "official_quality",
  "instagram_credentials",
  "instagram_blocked",
  "token_expiring",
  "connector_down",
  "database_down",
  "queue_down",
  "queue_stalled",
  "dead_letters",
] as const;

export type ProblemKind = (typeof PROBLEM_KINDS)[number];

/**
 * - `problem`: an urgent one will not pass by itself, or can get worse.
 * - `ok`: connected.
 * - `ignored`: nobody expects a connection (never paired, paused, unlinked).
 * - `unchanged`: somebody is pairing it now, so wait for the result.
 */
export type ConnectionState =
  | { state: "problem"; kind: ProblemKind; urgent: boolean }
  | { state: "ok" | "ignored" | "unchanged" };

/** Somebody did it, and is looking at the screen. The last two end a pairing
 *  that did not finish: a session that should be up never stops with them. */
const BY_A_PERSON = new Set([
  "paused",
  "unlinked",
  "pairing_timeout",
  "pairing_failed",
  "passkey_required",
  "network_unavailable",
  "connector_restarted",
]);

/** A number can be banned at its first login, before we know which one it is. */
const isBanned = (status: WhatsAppDeviceDTO["status"]): boolean =>
  status === "BANNED" || status === "TEMP_BANNED";

const urgent = (kind: ProblemKind): ConnectionState => ({
  state: "problem",
  kind,
  urgent: true,
});
const drop: ConnectionState = {
  state: "problem",
  kind: "disconnected",
  urgent: false,
};

type DeviceState = Pick<
  WhatsAppDeviceDTO,
  | "status"
  | "statusReason"
  | "identifier"
  | "phoneLastSeenAt"
  | "outreachPausedUntil"
>;

/** What the state of a device's connection means for who takes care of it. */
export function connectionState(device: DeviceState): ConnectionState {
  const { status, statusReason } = device;
  if (device.identifier === null && !isBanned(status)) {
    return { state: "ignored" };
  }

  switch (status) {
    case "CONNECTED":
      return { state: "ok" };
    case "QR_PENDING":
      return { state: "unchanged" };
    case "CONNECTING":
      if (statusReason === "pairing" || statusReason === "paired") {
        return { state: "unchanged" };
      }
      return statusReason === "reconnect_storm" ? urgent("unstable") : drop;
    case "DISCONNECTED":
      return statusReason === null || BY_A_PERSON.has(statusReason)
        ? { state: "ignored" }
        : drop;
    case "LOGGED_OUT":
      // Without a reason, it comes from the migration to the connector.
      return statusReason === null || BY_A_PERSON.has(statusReason)
        ? { state: "ignored" }
        : urgent("logged_out");
    case "BANNED":
      return urgent("banned");
    case "TEMP_BANNED":
      return urgent("temp_banned");
    case "REPLACED":
      return urgent("replaced");
    case "CLIENT_OUTDATED":
      return urgent("client_outdated");
    case "NEEDS_OPERATOR":
      return statusReason !== null && BY_A_PERSON.has(statusReason)
        ? { state: "ignored" }
        : urgent("needs_operator");
  }
}

/** Null when it works. A number that only waits for its first webhook is being
 *  set up by somebody. An Instagram account has the same states. */
export function officialProblem({
  type,
  status,
}: Pick<
  OfficialDeviceDTO | InstagramDeviceDTO,
  "type" | "status"
>): ProblemKind | null {
  const isInstagram = type === "INSTAGRAM";
  switch (status) {
    case "CREDENTIALS_INVALID":
      return isInstagram ? "instagram_credentials" : "official_credentials";
    case "BLOCKED":
      return isInstagram ? "instagram_blocked" : "official_blocked";
    case "ACTIVE":
    case "PENDING_WEBHOOK":
      return null;
  }
}

/** The token still works, and soon it will not: Pingo could not renew it. One
 *  that is already refused is another problem, told by itself. */
export const isTokenExpiring = (
  {
    status,
    tokenExpiresAt,
  }: Pick<OfficialDeviceDTO | InstagramDeviceDTO, "status" | "tokenExpiresAt">,
  now: number,
): boolean =>
  status !== "CREDENTIALS_INVALID" &&
  tokenExpiresAt !== null &&
  Date.parse(tokenExpiresAt) - now <= TOKEN_EXPIRING_DAYS * 24 * 60 * 60 * 1000;

/** Nobody takes its jobs, or they take too long. */
export const isQueueStalled = (
  {
    workers,
    oldestWaitingMs,
  }: { workers: number; oldestWaitingMs: number | null },
  limitMs: number,
): boolean => workers === 0 || (oldestWaitingMs ?? 0) > limitMs;

/** The phone stopped showing up, and WhatsApp unlinks a device without it. */
export const isPhoneSilent = (
  { phoneLastSeenAt }: DeviceState,
  now: number,
): boolean =>
  phoneLastSeenAt !== null &&
  now - Date.parse(phoneLastSeenAt) > PHONE_SILENT_DAYS * 24 * 60 * 60 * 1000;

/** WhatsApp refused a first contact: the earliest sign of a ban. */
export const isOutreachPaused = (
  { outreachPausedUntil }: DeviceState,
  now: number,
): boolean =>
  outreachPausedUntil !== null && Date.parse(outreachPausedUntil) > now;
