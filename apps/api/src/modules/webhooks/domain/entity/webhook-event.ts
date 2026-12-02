import type {
  DeviceAlertKind,
  DeviceEventPayloads,
  InstagramInteractionKind,
  MessageErrorDTO,
  MessageStatus,
  OfficialDeviceStatus,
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
  /** An official device started or stopped working. */
  "device.official_status": {
    status: OfficialDeviceStatus;
    reason: string | null;
  };
  "message.received": {
    messageId: string;
    chatId: string;
    /** null in an official device. */
    chatJid: string | null;
    phone: string | null;
    senderName: string | null;
    messageType: StoredMessageType;
    preview: string | null;
  };
  "message.sent": {
    /** The id the send returned; null for what the owner typed on the phone. */
    messageId: string | null;
    storedMessageId: string;
    chatId: string;
    /** null in an official device. */
    chatJid: string | null;
    phone: string | null;
    messageType: StoredMessageType;
    origin: "pingo" | "phone";
  };
  /** Somebody reacted to a message, changed it, or removed it (`emoji: ""`).
   *  A reaction is not a message: there is no `message.received` or
   *  `message.sent` for it. Theirs go to `onReceive`, ours to `onSend`. */
  "message.reaction": {
    chatId: string;
    /** null in an official or Instagram device. */
    chatJid: string | null;
    phone: string | null;
    /** The stored message it reacts to; null when it is not stored. */
    messageId: string | null;
    /** The provider's id of that message. */
    targetWaMessageId: string;
    emoji: string;
    fromMe: boolean;
    /** Who reacted: the JID, the phone or BSUID, the IGSID. null for ours. */
    sender: string | null;
    senderName: string | null;
    /** Ours, sent through Pingo: the id the send returned. */
    outboxId: string | null;
  };
  "message.status": {
    messageId: string;
    status: MessageStatus;
    reason: string | null;
    /** Official only, when it failed. */
    error?: MessageErrorDTO;
  };
  /** Instagram only: the person edited or deleted a message. Read it again. */
  "message.updated": {
    messageId: string;
    chatId: string;
    change: "edited" | "deleted";
  };
  /** Instagram only. Read it with the interactions of the device: it is public,
   *  and only its ids come here. It is also a message of the chat of who wrote
   *  it (`chatId`, `messageId`); `null` when Meta did not say who. */
  "comment.received": {
    interactionId: string;
    kind: Exclude<InstagramInteractionKind, "MENTION">;
    mediaId: string | null;
    chatId: string | null;
    messageId: string | null;
  };
  "mention.received": {
    interactionId: string;
    mediaId: string | null;
    chatId: string | null;
    messageId: string | null;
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
