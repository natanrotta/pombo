import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";
import type {
  DeviceProfileWork,
  SavedDeviceProfile,
} from "../value-object/device-profile";

/**
 * The device's own profile and the refreshes of it (`device-profile-refresh`).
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
  /** The refreshes that no worker was told about since `overdueBefore`: the
   *  asked ones, and the devices connected after their last refresh. They
   *  then count as told. */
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
  /** Saves the dead letter and ends the refresh, keeping the old profile. */
  failInternal(failure: QueueFailure<DeviceProfileWork>): Promise<void>;
  /** Asks again; false when the device is gone. */
  reopenInternal(deviceId: string, now: Date): Promise<boolean>;
  stateInternal(deviceId: string): Promise<WorkState>;
}
