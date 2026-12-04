import type { DeviceGroupDTO } from "@pingo/shared-types";

/** A number as WhatsApp really addresses it. */
/** A received message whose receipt is owed, as the connector stored it. */
export interface ReadReceiptOf {
  waMessageId: string;
  /** Who sent it in a group; null in a private chat. */
  senderJid: string | null;
}

export interface ResolvedRecipient {
  /** The canonical chat id. */
  jid: string;
  /** Digits. It may differ from what was typed: Brazilian numbers exist with
   *  and without the ninth digit. */
  phone: string | null;
}

export interface DownloadedMedia {
  data: Buffer;
  /** Declared by whoever sent the file: never trust it to render content. */
  mimeType: string;
  fileName: string | null;
}

/** The device's own WhatsApp profile, as the people it talks to see it. */
export interface OwnProfile {
  /** The number of the session (digits). */
  phone: string;
  /** The push name, or the business name of a business number. */
  name: string | null;
  about: string | null;
}

/** What a request for older messages of a chat started from. */
export interface HistoryRequest {
  /** False when the chat has no stored message to start from: nothing was
   *  asked. */
  requested: boolean;
  /** The oldest stored message, which the phone answers with what came before
   *  it. Null when nothing was asked. */
  oldestAt: Date | null;
}

/** `unauthorized`: it answers, but the two services have different tokens. */
export type ConnectorHealth = "up" | "down" | "unauthorized";

/**
 * What the API asks the connector to do right away. Sending is not here: it goes
 * through the send queue (`message`), so it survives both services being down.
 *
 * Every method but `isEnabled` and `checkHealth` throws `WA_GATEWAY_DISABLED` when WhatsApp is
 * off, and `CONNECTOR_UNAVAILABLE` when the connector does not answer. Reads
 * from WhatsApp throw `DEVICE_OFFLINE` when the session is not connected.
 */
export interface IWhatsAppGateway {
  isEnabled(): boolean;
  /** Whether the connector can be used now. It never throws. */
  checkHealth(): Promise<ConnectorHealth>;
  /** Opens the session, or starts a pairing when there are no keys. It returns
   *  before the session is up: the result shows in the device's `status`. */
  connect(deviceId: string): Promise<void>;
  /** Closes the session and keeps its keys. */
  pause(deviceId: string): Promise<void>;
  /** Unlinks the number and erases its keys. */
  logout(deviceId: string): Promise<void>;
  /** The QR on screen, or null. */
  getQr(deviceId: string): Promise<string | null>;
  requestPairingCode(deviceId: string, phone: string): Promise<string>;
  listGroups(deviceId: string): Promise<DeviceGroupDTO[]>;
  /** null when the number is not on WhatsApp. `phone` is digits only. */
  resolveRecipient(
    deviceId: string,
    phone: string,
  ): Promise<ResolvedRecipient | null>;
  /** Sends the read receipts of messages that Pingo already marked as read.
   *  `DEVICE_OFFLINE` when the session is not connected: nothing was sent. */
  sendReadReceipts(
    deviceId: string,
    chatJid: string,
    messages: ReadReceiptOf[],
  ): Promise<void>;
  downloadMedia(deviceId: string, messageId: string): Promise<DownloadedMedia>;
  /** Asks the phone for up to `count` messages of the chat before the oldest
   *  one stored. The answer comes later, as history the connector stores.
   *  `DEVICE_OFFLINE` when the session is not connected. */
  requestHistory(
    deviceId: string,
    chatJid: string,
    count: number,
  ): Promise<HistoryRequest>;
  /** The photo of a person or a group, by its canonical JID; null when it has
   *  none or the person hides it. The connector spaces these out per number. */
  fetchAvatar(deviceId: string, jid: string): Promise<DownloadedMedia | null>;
  /** The session's own profile. `DEVICE_OFFLINE` when it is not connected. */
  fetchOwnProfile(deviceId: string): Promise<OwnProfile>;
  /** The session's own photo, at the same pace as `fetchAvatar`; null when
   *  it has none. */
  fetchOwnAvatar(deviceId: string): Promise<DownloadedMedia | null>;
}
