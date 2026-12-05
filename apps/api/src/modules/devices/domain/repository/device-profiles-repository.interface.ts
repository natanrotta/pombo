import type { SavedDeviceProfile } from "../value-object/device-profile";

/**
 * The device's own profile and the refreshes of it (the device-profile loop).
 * A refresh is pending while `profile_requested_at` is set, or when the device
 * connected after its last one.
 */
export interface IDeviceProfilesRepository {
  // ── Tenant-scoped (request-driven, R1) ──────────────────────────────────
  /** Marks a refresh as asked for; false for a device of another account. */
  request(accountId: string, deviceId: string, now: Date): Promise<boolean>;
  /** The storage key of the device's photo; null when it has none, or when the
   *  device is of another account. */
  findAvatarKey(accountId: string, deviceId: string): Promise<string | null>;
  /** Stores the photo the user uploaded, which no refresh replaces after it;
   *  false for a device of another account, or one that is gone. The file of
   *  the photo it replaces is deleted by the trigger. */
  saveUploadedAvatar(
    accountId: string,
    deviceId: string,
    avatarKey: string,
    now: Date,
  ): Promise<boolean>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** The refreshes that are due and that no process took since
   *  `overdueBefore` (the lease): the asked ones, and the devices connected
   *  after their last refresh. They then count as taken (SKIP LOCKED). */
  claimPendingInternal(
    overdueBefore: Date,
    now: Date,
    limit: number,
  ): Promise<{ deviceId: string; since: Date | null }[]>;
  /** Ends the refresh with what the provider told. A `handle` updates the
   *  number or the username of the type. A photo the user uploaded is never
   *  replaced. False when the device is gone, or when the `avatarKey` given
   *  was not stored because the user uploaded one: its file is then the
   *  caller's to delete. */
  saveInternal(
    deviceId: string,
    profile: SavedDeviceProfile | null,
    now: Date,
  ): Promise<boolean>;
  /** Ends a refresh that failed, keeping the old profile: the next
   *  connection, or a person, asks again. */
  endInternal(deviceId: string, now: Date): Promise<void>;
}
