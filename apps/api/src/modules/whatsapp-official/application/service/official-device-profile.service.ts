import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { AnyDevice } from "@modules/devices/domain/entity/official-device.entity";
import type { IDeviceProfileSource } from "@modules/devices/domain/provider/device-profile-source.interface";
import type {
  FetchedDeviceProfile,
  ProfilePhoto,
} from "@modules/devices/domain/value-object/device-profile";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { readLimited } from "@shared/util/read-limited";

/** A profile photo is far smaller: WhatsApp shrinks it. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/**
 * The official number's own profile: its verified name and number (Meta's
 * phone number) and its WhatsApp business profile (about, photo). What may
 * pass (a limit, Meta down) is raised, and the old profile stays; a photo whose
 * link expired only leaves the device without one.
 */
@injectable()
export class OfficialDeviceProfileSource implements IDeviceProfileSource {
  readonly type = "WHATSAPP_OFFICIAL";

  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
  ) {}

  async fetchProfile(device: AnyDevice): Promise<FetchedDeviceProfile | null> {
    const credentials = await this.accounts.findCredentialsInternal(device.id);
    if (!credentials) return null; // deleted meanwhile
    const [phone, profile] = await this.official.call(credentials, (token) =>
      Promise.all([
        this.meta.getHealth(token, credentials.phoneNumberId),
        this.meta.getBusinessProfile(token, credentials.phoneNumberId),
      ]),
    );
    return {
      name: phone.verifiedName,
      about: profile.about,
      handle: phone.displayPhoneNumber || null,
      photo: profile.pictureUrl ? await this.photo(profile.pictureUrl) : null,
    };
  }

  private async photo(url: string): Promise<ProfilePhoto | null> {
    try {
      const { body, mimeType } = await this.meta.downloadPicture(url);
      const data = await readLimited(body, MAX_PHOTO_BYTES);
      return data && { data, mimeType };
    } catch (error) {
      if (error instanceof MetaApiError) return null;
      throw error;
    }
  }
}
