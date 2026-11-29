// ------------------------------------------------------------------
// Events — the per-device log (`/api/v1/devices/:id/updates` and the MCP tool).
// The connector writes it; the webhooks are derived from it.
// ------------------------------------------------------------------

import type { ChatMessageDTO, StoredMessageType } from "./conversations.js";
import type { DeviceStatus } from "./devices.js";
import type { MessageStatus } from "./messaging.js";

export const DEVICE_EVENT_TYPES = [
  "session.status",
  "message.received",
  "message.sent",
  "message.status",
  "device.alert",
] as const;

export type DeviceEventType = (typeof DEVICE_EVENT_TYPES)[number];

export const DEVICE_ALERT_KINDS = [
  /** The session stopped and needs a person, or is waiting out a ban. */
  "session_stopped",
  /** It reconnected too many times and is cooling down. */
  "reconnect_storm",
  /** The main phone has been silent for days; WhatsApp will unlink soon. */
  "phone_inactive",
  /** WhatsApp refused a first contact, so first contacts are paused. */
  "outreach_paused",
] as const;

export type DeviceAlertKind = (typeof DEVICE_ALERT_KINDS)[number];

interface StoredMessageRef {
  messageId: string;
  chatJid: string;
  messageType: StoredMessageType;
}

/** What each event type carries: ids and states, never message content. */
export interface DeviceEventPayloads {
  "session.status": {
    status: DeviceStatus;
    reason?: string;
    code?: number;
    identifier?: string;
  };
  "message.received": StoredMessageRef;
  /** `origin: "phone"` is what the owner typed on another device. `outboxId` is
   *  the `messageId` returned by the send. */
  "message.sent": StoredMessageRef & {
    origin: "pingo" | "phone";
    outboxId?: string;
  };
  "message.status": {
    outboxId: string;
    status: MessageStatus;
    reason?: string;
  };
  "device.alert": {
    kind: DeviceAlertKind;
    reason?: string;
    code?: number;
    /** When the condition ends by itself. */
    until?: string;
  };
}

export type DeviceEventDTO = {
  [T in DeviceEventType]: {
    seq: number;
    type: T;
    payload: DeviceEventPayloads[T];
    /** The stored message of `message.received` / `message.sent`; `null` when
     *  it was already purged. Absent on the other types. */
    message?: ChatMessageDTO | null;
    createdAt: string;
  };
}[DeviceEventType];

/** `GET /api/v1/devices/:id/updates`. Keep `cursor` and pass it next time. */
export interface DeviceUpdatesDTO {
  events: DeviceEventDTO[];
  cursor: number;
  /** There is more: ask again now. */
  hasMore: boolean;
  /** Events after the given cursor were purged: read the chats to catch up. */
  gap: boolean;
}
