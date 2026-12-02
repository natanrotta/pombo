import type { DeviceGroupDTO } from "@pingo/shared-types";

/** A number as WhatsApp really addresses it. */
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

/** `unauthorized`: it answers, but the two services have different tokens. */
export type ConnectorHealth = "up" | "down" | "unauthorized";

/**
 * What the API asks the connector to do right away. Sending is not here: it goes
 * through the outbox table, so it survives both services being down.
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
  /** Sends read receipts for a chat's unread messages. Returns how many. */
  markRead(deviceId: string, chatJid: string): Promise<number>;
  downloadMedia(deviceId: string, messageId: string): Promise<DownloadedMedia>;
  /** The photo of a person or a group, by its canonical JID; null when it has
   *  none or the person hides it. The connector spaces these out per number. */
  fetchAvatar(deviceId: string, jid: string): Promise<DownloadedMedia | null>;
}
