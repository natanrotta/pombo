// ------------------------------------------------------------------
// Devices — `/api/devices/*` wire contract. Dates are ISO-8601 strings.
// ------------------------------------------------------------------

import type { InstagramApi } from "./instagram.js";
import type { OfficialDeviceStatus } from "./official.js";

/** `WHATSAPP` is the unofficial one, a session of the connector.
 *  `WHATSAPP_OFFICIAL` is Meta's Cloud API, and `INSTAGRAM` a professional
 *  account of Instagram. It never changes. Mirrors the Prisma `device_type`
 *  enum. */
export const DEVICE_TYPES = [
  "WHATSAPP",
  "WHATSAPP_OFFICIAL",
  "INSTAGRAM",
] as const;

export type DeviceType = (typeof DEVICE_TYPES)[number];

/** Lifecycle of a WhatsApp session, written by the connector. Mirrors the
 *  Prisma `device_status` enum. Only `CONNECTED` can send. */
export const DEVICE_STATUSES = [
  "DISCONNECTED",
  "CONNECTING",
  "QR_PENDING",
  "CONNECTED",
  "LOGGED_OUT",
  "REPLACED",
  "TEMP_BANNED",
  "BANNED",
  "CLIENT_OUTDATED",
  "NEEDS_OPERATOR",
] as const;

export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

/** The main phone is worth a warning after this many days without a sign of
 *  life: WhatsApp unlinks the device after about 14. */
export const PHONE_SILENT_DAYS = 10;

/** A token of Meta that expires is worth a warning this many days before its
 *  end. Pingo tries to renew it every night from 10 days before, so one this
 *  close was not renewed: only a new login with Meta (or a new token) keeps
 *  the device working. */
export const TOKEN_EXPIRING_DAYS = 7;

/**
 * Every webhook of a device, one per kind of event. The API's queue, DTO and
 * repository build on this list, so a hook added here exists everywhere.
 * `onWaiting` is one call for many chats that wait for an answer
 * (`WaitingSettings`); `onComment` (a comment, or a comment of a live) and
 * `onMention` (somebody mentioned the account) are Instagram only.
 */
export const DEVICE_WEBHOOK_HOOKS = [
  "onConnect",
  "onDisconnect",
  "onReceive",
  "onMessageStatus",
  "onSend",
  "onWaiting",
  "onComment",
  "onMention",
] as const;

export type DeviceWebhookHook = (typeof DEVICE_WEBHOOK_HOOKS)[number];

/**
 * The port of a webhook URL: 443, or one from 1024 up. A port under 1024 is a
 * well-known service (SSH, SMTP, …) that a webhook has no business reaching.
 * `URL` drops a default port, so an empty one is the scheme's own.
 */
export const isAllowedWebhookPort = (url: URL): boolean => {
  const port =
    url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);
  return port === 443 || port >= 1024;
};

/** The hooks each type of device calls. A URL for any other one is refused:
 *  that type never emits its event. */
export const DEVICE_TYPE_WEBHOOKS: Readonly<
  Record<DeviceType, readonly DeviceWebhookHook[]>
> = {
  WHATSAPP: [
    "onConnect",
    "onDisconnect",
    "onReceive",
    "onSend",
    "onMessageStatus",
    "onWaiting",
  ],
  WHATSAPP_OFFICIAL: ["onReceive", "onSend", "onMessageStatus", "onWaiting"],
  INSTAGRAM: [
    "onReceive",
    "onSend",
    "onMessageStatus",
    "onComment",
    "onMention",
    "onWaiting",
  ],
};

/**
 * Per-event webhook delivery URLs. One HMAC `webhookSecret` (per device) signs
 * every event; each URL is where that event type is POSTed. `null` means
 * "don't deliver this event".
 */
export type DeviceWebhooks = Record<DeviceWebhookHook, string | null>;

/** When `onWaiting` is called, and what the agent then gets. The limit that is
 *  reached first decides. */
export interface WaitingSettings {
  /** This many chats have new messages. */
  maxChats: number;
  /** A new message has waited this long. */
  maxWaitMinutes: number;
  /** How many messages of each chat the agent gets, new and old together. */
  messagesPerChat: number;
}

/** What each setting accepts. A new device starts at 10 chats, 15 minutes and
 *  15 messages (the defaults of the database). */
export const WAITING_LIMITS = {
  maxChats: { min: 1, max: 100 },
  maxWaitMinutes: { min: 1, max: 120 },
  messagesPerChat: { min: 1, max: 50 },
} as const satisfies Record<
  keyof WaitingSettings,
  { min: number; max: number }
>;

/** What both types have. */
interface DeviceBaseDTO {
  id: string;
  name: string;
  webhooks: DeviceWebhooks;
  /** `onReceive` is also signed with the receiver's secret. The secret itself is
   *  never returned. */
  hasReceiveSecret: boolean;
  /** Like `hasReceiveSecret`, for `onWaiting`. */
  hasWaitingSecret: boolean;
  waiting: WaitingSettings;
  /** The device's own photo, a path of the API that changes with the photo
   *  (`GET /devices/:id/avatar`). `null` when there is none: show the initials. */
  avatarUrl: string | null;
  profile: DeviceProfileDTO;
  createdAt: string;
  updatedAt: string;
}

/** The device's own profile as its provider shows it, refreshed by
 *  `POST /devices/:id/profile-refresh` and after each connection. */
export interface DeviceProfileDTO {
  /** The name the provider shows (push name, verified name, Instagram name).
   *  Not the device's `name`, which the user chose. */
  name: string | null;
  /** The about (WhatsApp) or the biography (Instagram), when there is one. */
  about: string | null;
  /** A refresh is queued or running. */
  refreshing: boolean;
  /** When the last refresh ended. `null`: never. */
  checkedAt: string | null;
}

/** An unofficial device. */
export interface WhatsAppDeviceDTO extends DeviceBaseDTO {
  type: "WHATSAPP";
  /** The paired WhatsApp number — `null` until pairing. */
  identifier: string | null;
  status: DeviceStatus;
  /** Machine-readable cause of the last change (`connection_lost`, …). New
   *  values can appear: show the status when the reason is not known. */
  statusReason: string | null;
  /** WhatsApp's own code for the last change, when it sent one. */
  statusCode: number | null;
  statusChangedAt: string | null;
  /** End of a temporary ban. */
  resumeAt: string | null;
  /** Last sign of life of the main phone. WhatsApp unlinks the device after
   *  about 14 days without it. */
  phoneLastSeenAt: string | null;
  /** While in the future, messages to people who never wrote are refused. */
  outreachPausedUntil: string | null;
  lastConnectedAt: string | null;
  /** Chosen at creation: the pairing imports the last 90 days of messages. */
  syncHistory: boolean;
}

/** An official device. It has no session, so it is never connected or
 *  disconnected, and nothing of Meta's token is ever returned. */
export interface OfficialDeviceDTO extends DeviceBaseDTO {
  type: "WHATSAPP_OFFICIAL";
  /** The number (digits). */
  identifier: string;
  status: OfficialDeviceStatus;
  /** A `MetaErrorReason`, or what Meta's health check said. New values can
   *  appear. */
  statusReason: string | null;
  statusChangedAt: string;
  wabaId: string;
  phoneNumberId: string;
  /** The number as Meta writes it. */
  displayPhoneNumber: string;
  verifiedName: string | null;
  /** `GREEN`, `YELLOW`, `RED` or another value of Meta. */
  qualityRating: string | null;
  /** `null` when the token does not expire. */
  tokenExpiresAt: string | null;
  firstWebhookAt: string | null;
}

/** A professional account of Instagram. Nothing of the token is ever returned. */
export interface InstagramDeviceDTO extends DeviceBaseDTO {
  type: "INSTAGRAM";
  /** `@username`. */
  identifier: string;
  /** What Meta calls the account, also in its webhooks. */
  instagramId: string;
  username: string;
  /** Which of Meta's APIs accepts the token. */
  api: InstagramApi;
  /** The same states as an official device: it has no session either. */
  status: OfficialDeviceStatus;
  /** A `MetaErrorReason`, or what the health check said. New values can
   *  appear. */
  statusReason: string | null;
  statusChangedAt: string;
  /** `null` when it does not expire, or Meta does not say. */
  tokenExpiresAt: string | null;
  firstWebhookAt: string | null;
}

/** `GET /devices`, `GET /devices/:id` and the PATCHes. Never carries the
 *  `webhookSecret`. */
export type DeviceResponseDTO =
  WhatsAppDeviceDTO | OfficialDeviceDTO | InstagramDeviceDTO;

/** `POST /devices` body: an unofficial device. */
export interface RegisterDeviceRequestDTO {
  /** 1–100 chars, unique within the account (`DEVICE_NAME_TAKEN`). */
  name: string;
  /** The pairing asks the phone for the last `HISTORY_SYNC_DAYS` days and
   *  stores those messages. Off when absent: only the chats are learned. */
  syncHistory?: boolean;
}

/** `PATCH /devices/:id` body: renames a device of any type. Trimmed, 1–100
 *  chars, unique within the account (`DEVICE_NAME_TAKEN`). */
export interface RenameDeviceRequestDTO {
  name: string;
}

/** `POST /devices` 201 — the only time the `webhookSecret` is ever returned. */
export interface RegisterDeviceResponseDTO {
  id: string;
  webhookSecret: string;
}

/** `PATCH /devices/:id/webhooks` body. Partial: an absent key leaves the URL
 *  unchanged, `null` clears it. Unknown keys are rejected. A URL is `https`
 *  only, and only for a hook of the type (`DEVICE_TYPE_WEBHOOKS`, otherwise
 *  `WEBHOOK_NOT_AVAILABLE`). */
export interface UpdateDeviceWebhooksRequestDTO extends Partial<DeviceWebhooks> {
  /** `whsec_<base64>`, created by the system that receives `onReceive`. With it, that webhook also carries the Standard Webhooks
   *  headers (https://www.standardwebhooks.com). */
  onReceiveSecret?: string | null;
  /** The same, for `onWaiting`. */
  onWaitingSecret?: string | null;
  waiting?: Partial<WaitingSettings>;
}

/** `GET /devices/:id/qr` — polled while pairing. `qr` is non-null only while
 *  `status === "QR_PENDING"`; `{ QR_PENDING, null }` is a legal transient. */
export interface DeviceQrResponseDTO {
  status: DeviceStatus;
  /** Raw QR payload to render — not an image. */
  qr: string | null;
}

/** `POST /devices/:id/pairing-code` body: the number being paired. */
export interface RequestPairingCodeRequestDTO {
  phone: string;
}

/** `POST /devices/:id/pairing-code` 200. Typed on the phone under Linked
 *  devices; it lasts about two and a half minutes. */
export interface PairingCodeResponseDTO {
  /** `ABCD-1234`. */
  code: string;
}

/** `GET /devices/:id/groups` item. `jid` (`<id>@g.us`) is the recipient of a
 *  group send. Needs a live session (`DEVICE_OFFLINE` otherwise). */
export interface DeviceGroupDTO {
  jid: string;
  name: string;
}

/** `POST /devices/:id/{connect,disconnect,unlink}`. Disconnect keeps the
 *  pairing; unlink erases it. */
export interface DeviceConnectionResponseDTO {
  id: string;
  status: DeviceStatus;
}

/** `GET /devices/:id/connection-log` item, newest first. Kept for 90 days. */
export interface ConnectionLogEntryDTO {
  id: string;
  status: DeviceStatus;
  reason: string | null;
  code: number | null;
  createdAt: string;
}

/** How far back an import of the WhatsApp Web history goes. */
export const HISTORY_SYNC_DAYS = 90;

/** What started an import: the pairing (when the device was created with
 *  `syncHistory`) or a person ("sync now"). */
export const HISTORY_SYNC_TRIGGERS = ["PAIRING", "MANUAL"] as const;
export type HistorySyncTrigger = (typeof HISTORY_SYNC_TRIGGERS)[number];

/** QUEUED and RUNNING are active: one at a time per device. The messages an
 *  import stored stay whatever its end. */
export const HISTORY_SYNC_STATUSES = [
  "QUEUED",
  "RUNNING",
  "DONE",
  "FAILED",
  "CANCELED",
] as const;
export type HistorySyncStatus = (typeof HISTORY_SYNC_STATUSES)[number];

/** An import of the WhatsApp Web history of a device. `done` of `total`:
 *  chats for a MANUAL one, the percent the phone reports for a PAIRING one
 *  (`total` 100). `total` is 0 until it is known. */
export interface HistorySyncDTO {
  id: string;
  deviceId: string;
  /** The device's name, for the progress widget. */
  deviceName: string;
  trigger: HistorySyncTrigger;
  status: HistorySyncStatus;
  total: number;
  done: number;
  /** An `ErrorCode` when FAILED (`HISTORY_SYNC_UNAVAILABLE`, …). */
  errorCode: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/** `GET /history-syncs` query. `active=true`: only QUEUED and RUNNING. */
export interface ListHistorySyncsQueryDTO {
  active?: boolean;
}
