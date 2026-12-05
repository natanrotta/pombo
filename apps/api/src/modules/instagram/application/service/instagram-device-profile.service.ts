import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { AnyDevice } from "@modules/devices/domain/entity/official-device.entity";
import type { IDeviceProfileSource } from "@modules/devices/domain/provider/device-profile-source.interface";
import type {
  FetchedDeviceProfile,
  ProfilePhoto,
} from "@modules/devices/domain/value-object/device-profile";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { AppError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { readLimited } from "@shared/util/read-limited";

/** A profile photo is far smaller: Meta shrinks it. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/**
 * The Instagram account's own profile: its name, username, biography and photo.
 * A refusal of Meta that may pass (a limit, Meta down) is raised, and the old
 * profile stays until the next refresh; a photo the CDN refuses only leaves the device without one.
 */
@injectable()
export class InstagramDeviceProfileSource implements IDeviceProfileSource {
  readonly type = "INSTAGRAM";

  constructor(
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
  ) {}

  async fetchProfile(device: AnyDevice): Promise<FetchedDeviceProfile | null> {
    const credentials = await this.accounts.findCredentialsInternal(device.id);
    if (!credentials) return null;
    const profile = await this.instagram.call(credentials, (access) =>
      this.graph.ownProfile(access),
    );
    return {
      name: profile.name,
      about: profile.biography,
      handle: profile.username,
      photo: profile.pictureUrl ? await this.photo(profile.pictureUrl) : null,
    };
  }

  private async photo(url: string): Promise<ProfilePhoto | null> {
    try {
      const { body, mimeType } = await this.graph.download(url);
      const data = await readLimited(body, MAX_PHOTO_BYTES);
      return data && { data, mimeType };
    } catch (error) {
      // Expired or too large; a 5xx or a 429 of the CDN is raised.
      if (
        error instanceof InstagramApiError ||
        (error instanceof AppError && error.code === ErrorCodes.MEDIA_TOO_LARGE)
      ) {
        return null;
      }
      throw error;
    }
  }
}
