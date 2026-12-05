/** The device's own profile as Pingo last read it from its provider. */
export interface DeviceProfileState {
  /** The photo in the storage. Null: none, or not fetched yet. */
  avatarKey: string | null;
  /** When the user uploaded that photo: a refresh then never replaces it.
   *  Null: the photo, if any, is the provider's. */
  avatarUploadedAt: Date | null;
  name: string | null;
  about: string | null;
  /** A refresh was asked for and has not ended. */
  requestedAt: Date | null;
  /** When the last refresh ended. */
  checkedAt: Date | null;
}

export const NO_PROFILE: DeviceProfileState = {
  avatarKey: null,
  avatarUploadedAt: null,
  name: null,
  about: null,
  requestedAt: null,
  checkedAt: null,
};

/** A photo as the provider gave it. */
export interface ProfilePhoto {
  data: Buffer;
  /** Declared by the provider: checked before it is stored. */
  mimeType: string;
}

/** What a provider tells of the device's own account. */
export interface FetchedDeviceProfile {
  /** The push name, the verified name or the name of the Instagram account. */
  name: string | null;
  /** The about, or the biography. */
  about: string | null;
  /** The number (digits) or the username, as the provider has it now. Null
   *  keeps the one stored. */
  handle: string | null;
  /** Null: it has none. */
  photo: ProfilePhoto | null;
}

/** What a refresh saves. `avatarKey: undefined` keeps the stored photo. */
export interface SavedDeviceProfile {
  name: string | null;
  about: string | null;
  handle: string | null;
  avatarKey: string | null | undefined;
}

export interface DeviceProfileWork {
  deviceId: string;
}

/** Where the device's own photo is stored. A new photo has a new version, so
 *  its address changes and no browser shows the old one from its cache. */
export const deviceAvatarKey = (
  accountId: string,
  deviceId: string,
  version: string,
): string => `avatars/${accountId}/${deviceId}/device/${version}`;
