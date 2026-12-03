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
  createdAt: string;
  updatedAt: string;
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
  /** `whsec_<base64>`, created by who receives `onReceive` (an OpenBot routine,
   *  for example). With it, that webhook also carries the Standard Webhooks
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
