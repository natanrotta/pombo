// ------------------------------------------------------------------
// Events — the per-device log (`/api/v1/devices/:id/updates` and the MCP tool).
// The connector writes most of it; the webhooks are derived from it.
// ------------------------------------------------------------------

import type { ChatMessageDTO, StoredMessageType } from "./conversations.js";
import type { DeviceStatus } from "./devices.js";
import type { MessageErrorDTO } from "./meta-errors.js";
import type { MessageStatus } from "./messaging.js";
import type { InstagramInteractionKind } from "./instagram.js";
import type { OfficialDeviceStatus } from "./official.js";

export const DEVICE_EVENT_TYPES = [
  "session.status",
  "official.status",
  "message.received",
  "message.sent",
  "message.status",
  "device.alert",
  "chats.waiting",
  "message.updated",
  "interaction.received",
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

/** Why an agent is called to answer: enough chats, or one waited too long. */
export type WaitingReason = "chat_limit" | "wait_time";

export type DeviceAlertKind = (typeof DEVICE_ALERT_KINDS)[number];

interface StoredMessageRef {
  messageId: string;
  chatId: string;
  /** `null` in an official device. */
  chatJid: string | null;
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
  /** An official device started or stopped working. */
  "official.status": { status: OfficialDeviceStatus; reason?: string };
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
    /** Official only, when it failed. */
    error?: MessageErrorDTO;
  };
  "device.alert": {
    kind: DeviceAlertKind;
    reason?: string;
    code?: number;
    /** When the condition ends by itself. */
    until?: string;
  };
  /** Instagram only: the person edited or deleted a message. */
  "message.updated": StoredMessageRef & { change: "edited" | "deleted" };
  /** Instagram only: a comment, a comment of a live, or a mention. Read it with
   *  the interactions of the device. */
  "interaction.received": {
    interactionId: string;
    kind: InstagramInteractionKind;
    mediaId: string | null;
  };
  /** Chats wait for an answer, and they had not been announced yet. */
  "chats.waiting": {
    reason: WaitingReason;
    /** How many of them. */
    chats: number;
    /** When the oldest message that was not announced yet was sent. */
    waitingSince: string;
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
