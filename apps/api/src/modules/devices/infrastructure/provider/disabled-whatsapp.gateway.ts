import { injectable } from "tsyringe";
import type { DeviceGroupDTO } from "@pingo/shared-types";
import type {
  ConnectorHealth,
  DownloadedMedia,
  HistoryRequest,
  IWhatsAppGateway,
  OwnProfile,
  ResolvedRecipient,
} from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import { ConflictError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Bound when `WHATSAPP_ENABLED=false`. `logout` succeeds, so a device can still
 * be deleted: with WhatsApp off there is no session to end.
 */
@injectable()
export class DisabledWhatsAppGateway implements IWhatsAppGateway {
  isEnabled(): boolean {
    return false;
  }

  async checkHealth(): Promise<ConnectorHealth> {
    return "down";
  }

  async logout(): Promise<void> {}

  async connect(): Promise<void> {
    throw this.disabled();
  }

  async pause(): Promise<void> {
    throw this.disabled();
  }

  async getQr(): Promise<string | null> {
    return null;
  }

  async requestPairingCode(): Promise<string> {
    throw this.disabled();
  }

  async listGroups(): Promise<DeviceGroupDTO[]> {
    throw this.disabled();
  }

  async resolveRecipient(): Promise<ResolvedRecipient | null> {
    throw this.disabled();
  }

  async sendReadReceipts(): Promise<void> {
    throw this.disabled();
  }

  async downloadMedia(): Promise<DownloadedMedia> {
    throw this.disabled();
  }

  async fetchAvatar(): Promise<DownloadedMedia | null> {
    throw this.disabled();
  }

  async fetchOwnProfile(): Promise<OwnProfile> {
    throw this.disabled();
  }

  async fetchOwnAvatar(): Promise<DownloadedMedia | null> {
    throw this.disabled();
  }

  async requestHistory(): Promise<HistoryRequest> {
    throw this.disabled();
  }

  private disabled(): ConflictError {
    return new ConflictError(
      "The WhatsApp integration is disabled in this environment",
      undefined,
      ErrorCodes.WA_GATEWAY_DISABLED,
    );
  }
}
