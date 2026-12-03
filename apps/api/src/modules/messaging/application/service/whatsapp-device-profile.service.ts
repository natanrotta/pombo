import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { AnyDevice } from "@modules/devices/domain/entity/official-device.entity";
import type { IDeviceProfileSource } from "@modules/devices/domain/provider/device-profile-source.interface";
import type { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { FetchedDeviceProfile } from "@modules/devices/domain/value-object/device-profile";
import { AppError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * The WhatsApp Web number's own profile, through its session in the connector:
 * the number, the push (or business) name, the about and the photo. A session
 * that is not connected has nothing to say now: the next connection refreshes
 * it by itself.
 */
@injectable()
export class WhatsAppDeviceProfileSource implements IDeviceProfileSource {
  readonly type = "WHATSAPP";

  constructor(
    @inject(DI_TOKENS.WhatsAppGateway)
    private readonly gateway: IWhatsAppGateway,
  ) {}

  async fetchProfile(device: AnyDevice): Promise<FetchedDeviceProfile | null> {
    if (device.type !== "WHATSAPP" || !device.isConnected) return null;
    if (!this.gateway.isEnabled()) return null;
    try {
      const profile = await this.gateway.fetchOwnProfile(device.id);
      const photo = await this.gateway.fetchOwnAvatar(device.id);
      return {
        name: profile.name,
        about: profile.about,
        handle: profile.phone || null,
        photo: photo && { data: photo.data, mimeType: photo.mimeType },
      };
    } catch (error) {
      if (
        error instanceof AppError &&
        error.code === ErrorCodes.DEVICE_OFFLINE
      ) {
        return null;
      }
      throw error;
    }
  }
}
