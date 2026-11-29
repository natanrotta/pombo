import type {
  DeviceAlertKind,
  DeviceEventPayloads,
  MessageStatus,
  StoredMessageType,
} from "@pingo/shared-types";

/** What each webhook type carries. `message.received` and `message.sent` have a
 *  short preview: the full message is fetched through the API or MCP. */
export interface WebhookData {
  "device.connected": { identifier: string | null };
  "device.disconnected": { reason: string | null };
  "device.logged_out": { reason: string | null };
  /** The session stopped for another reason and will not come back alone. */
  "device.stopped": { status: string; reason: string | null };
  "device.alert": {
    kind: DeviceAlertKind;
    reason: string | null;
    until: string | null;
  };
  "message.received": {
    messageId: string;
    chatJid: string;
    phone: string | null;
    senderName: string | null;
    messageType: StoredMessageType;
    preview: string | null;
  };
  "message.sent": {
    /** The id the send returned; null for what the owner typed on the phone. */
    messageId: string | null;
    storedMessageId: string;
    chatJid: string;
    phone: string | null;
    messageType: StoredMessageType;
    origin: "pingo" | "phone";
  };
  "message.status": {
    messageId: string;
    status: MessageStatus;
    reason: string | null;
  };
  /** Read the chats with the MCP tool `whatsapp_waiting_chats`. */
  "chats.waiting": DeviceEventPayloads["chats.waiting"];
}

export type WebhookType = keyof WebhookData;

/**
 * The POSTed envelope. `eventId` is stable across retries and manual resends,
 * so the receiver can drop duplicates. `seq` is the position in the device's
 * event log: passing it as the updates cursor continues from here.
 */
export type WebhookEvent = {
  [T in WebhookType]: {
    eventId: string;
    type: T;
    deviceId: string;
    seq: number;
    /** When it happened, ISO-8601. */
    timestamp: string;
    data: WebhookData[T];
  };
}[WebhookType];
