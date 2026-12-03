import type { DeviceGroupDTO } from "@pingo/shared-types";
import type {
  ConnectorHealth,
  DownloadedMedia,
  IWhatsAppGateway,
  ResolvedRecipient,
} from "@modules/devices/domain/provider/whatsapp-gateway.interface";

/** A connector stand-in. Set `failure` to make every call throw it. */
export class FakeWhatsAppGateway implements IWhatsAppGateway {
  enabled = true;
  health: ConnectorHealth = "up";
  failure: Error | null = null;
  qr: string | null = null;
  groups: DeviceGroupDTO[] = [];
  /** By typed digits. A number that is not here is not on WhatsApp. */
  readonly recipients = new Map<string, ResolvedRecipient>();
  media: DownloadedMedia = {
    data: Buffer.from("bytes"),
    mimeType: "image/png",
    fileName: null,
  };
  unread = 0;
  /** By JID. A JID that is not here has no photo. */
  readonly avatars = new Map<string, DownloadedMedia>();
  /** `method:deviceId[:argument]`, in order. */
  readonly calls: string[] = [];
  /** Runs during a call, to play what the connector writes to the database. */
  onCall: (call: string) => void = () => {};

  isEnabled(): boolean {
    return this.enabled;
  }

  async checkHealth(): Promise<ConnectorHealth> {
    return this.health;
  }

  async connect(deviceId: string): Promise<void> {
    this.record(`connect:${deviceId}`);
  }

  async pause(deviceId: string): Promise<void> {
    this.record(`pause:${deviceId}`);
  }

  async logout(deviceId: string): Promise<void> {
    this.record(`logout:${deviceId}`);
  }

  async getQr(deviceId: string): Promise<string | null> {
    this.record(`getQr:${deviceId}`);
    return this.qr;
  }

  async requestPairingCode(deviceId: string, phone: string): Promise<string> {
    this.record(`requestPairingCode:${deviceId}:${phone}`);
    return "ABCD-1234";
  }

  async listGroups(deviceId: string): Promise<DeviceGroupDTO[]> {
    this.record(`listGroups:${deviceId}`);
    return this.groups;
  }

  async resolveRecipient(
    deviceId: string,
    phone: string,
  ): Promise<ResolvedRecipient | null> {
    this.record(`resolveRecipient:${deviceId}:${phone}`);
    return this.recipients.get(phone) ?? null;
  }

  async markRead(deviceId: string, chatJid: string): Promise<number> {
    this.record(`markRead:${deviceId}:${chatJid}`);
    return this.unread;
  }

  async fetchAvatar(
    deviceId: string,
    jid: string,
  ): Promise<DownloadedMedia | null> {
    this.record(`fetchAvatar:${deviceId}:${jid}`);
    return this.avatars.get(jid) ?? null;
  }

  async downloadMedia(
    deviceId: string,
    messageId: string,
  ): Promise<DownloadedMedia> {
    this.record(`downloadMedia:${deviceId}:${messageId}`);
    return this.media;
  }

  private record(call: string): void {
    this.calls.push(call);
    if (this.failure) throw this.failure;
    this.onCall(call);
  }
}
