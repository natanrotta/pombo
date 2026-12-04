// ------------------------------------------------------------------
// Events — the per-device log (`/api/v1/devices/:id/updates` and the MCP tool).
// The connector writes most of it; the webhooks are derived from it.
// ------------------------------------------------------------------

import type { ChatMessageDTO, StoredMessageType } from "./conversations.js";
import type { DeviceStatus, HistorySyncStatus } from "./devices.js";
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
  "message.reaction",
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
   *  the `messageId` returned by the send, which on every channel is also the
   *  id of the message in the chat (`messageId` here). */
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
    /** Official and Instagram: what was sent was a reaction (`type: "reaction"`), so no
     *  message of the chat has this id; read it with `GET /messages/:id`. When
     *  it went, it shows on the message it reacts to. Absent for a message. */
    messageType?: "reaction";
  };
  /** Somebody reacted to a message, changed the reaction, or removed it
   *  (`emoji: ""`). A reaction is not a message: it is not in the chat. */
  "message.reaction": {
    chatId: string;
    /** `null` in an official or Instagram device. */
    chatJid: string | null;
    /** Our id of the message it reacts to; `null` when that one is not stored. */
    messageId: string | null;
    /** The provider's id of that message (`ChatMessageDTO.waMessageId`). */
    targetWaMessageId: string;
    /** Empty when the reaction was removed. */
    emoji: string;
    fromMe: boolean;
    /** Who reacted: the JID, the phone or BSUID, the IGSID. `null` for ours. */
    sender: string | null;
    senderName: string | null;
    /** Ours, sent through Pingo: the `messageId` returned by the send. */
    outboxId?: string;
  };
  "device.alert": {
    kind: DeviceAlertKind;
    reason?: string;
    code?: number;
    /** When the condition ends by itself. */
    until?: string;
  };
  /** The author edited a message, or deleted it for everyone (WhatsApp and
   *  Instagram). */
  "message.updated": StoredMessageRef & {
    change: "edited" | "deleted";
    /** A delete for everyone asked through Pingo: the `messageId` returned by
     *  the delete. */
    outboxId?: string;
  };
  /** Instagram only: a comment, a comment of a live, or a mention. Read it with
   *  the interactions of the device. */
  "interaction.received": {
    interactionId: string;
    kind: InstagramInteractionKind;
    mediaId: string | null;
    /** The chat of who wrote it, and its message there; `null` when Meta did
     *  not say who it was. */
    chatId: string | null;
    messageId: string | null;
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
    /** The stored message of `message.received` / `message.sent`, or the one
     *  that `message.reaction` reacts to; `null` when it is not stored (any
     *  more). Absent on the other types. */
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

/**
 * What the dashboard's live stream (`GET /api/events/live`, Server-Sent
 * Events) tells, as it is committed, whoever wrote it. It carries ids only:
 * read the rest with the routes of the chats and the devices.
 */
export const LIVE_EVENT_TYPES = [
  /** A message came in or went out. */
  "message.created",
  /** Its status, its text, or it was deleted. */
  "message.updated",
  /** A reaction came, changed or went. `messageId` is null when the message
   *  it reacts to is not stored, or when many went at once. */
  "message.reaction",
  /** The file of a message was stored, or is gone. */
  "media.updated",
  /** It was read, or its name or photo changed. */
  "chat.updated",
  /** A device was added, renamed, removed, or its status changed. */
  "device.updated",
  /** An import of the history started, moved or ended: `historySync` has it. */
  "history_sync.progress",
] as const;

export type LiveEventType = (typeof LIVE_EVENT_TYPES)[number];

/** Which way a message of a live event went. */
export type MessageDirection = "inbound" | "outbound";

/** The `data` of an unnamed event of the live stream. */
export interface LiveEventDTO {
  type: LiveEventType;
  deviceId: string;
  chatId: string | null;
  messageId: string | null;
  /** Only in `message.created`: whether it came in or went out. */
  direction?: MessageDirection;
  /** Only in `history_sync.progress`: where the import is, so the widget
   *  needs no read per step. */
  historySync?: HistorySyncProgressDTO;
}

/** The numbers of an import, as `history_sync.progress` carries them. */
export interface HistorySyncProgressDTO {
  id: string;
  status: HistorySyncStatus;
  done: number;
  total: number;
  errorCode: string | null;
}

/**
 * How often the live stream sends `event: ping` (empty data) while nothing
 * else happens: a browser that hears nothing for twice as long takes the
 * stream for dead and opens another.
 */
export const LIVE_HEARTBEAT_MS = 25_000;

/**
 * The `data` of `event: ready`, the first one of every connection. The stream
 * does not replay: after a reconnection (a `ready` that is not the first) and
 * after `event: resync`, read again what is on screen.
 */
export interface LiveReadyDTO {
  serverTime: string;
}
