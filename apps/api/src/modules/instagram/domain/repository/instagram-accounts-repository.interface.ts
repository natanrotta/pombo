import type { InstagramApi, OfficialDeviceStatus } from "@pingo/shared-types";

export interface RegisterInstagramDeviceData {
  accountId: string;
  name: string;
  webhookSecret: string;
  instagramId: string;
  username: string;
  api: InstagramApi;
  token: string;
  tokenExpiresAt: Date | null;
}

/** What it takes to call Meta for a device. */
export interface InstagramCredentials {
  accountId: string;
  deviceId: string;
  instagramId: string;
  username: string;
  api: InstagramApi;
  status: OfficialDeviceStatus;
  /** Null when it was sealed with another key. */
  token: string | null;
  tokenChangedAt: Date;
  tokenExpiresAt: Date | null;
}

/** A device, found by what Meta calls it. */
export interface InstagramTarget {
  accountId: string;
  deviceId: string;
  instagramId: string;
  username: string;
}

/**
 * The Instagram devices and their tokens. The token is sealed here and opened
 * here: nothing else sees the sealed one. `IDevicesRepository` reads a device
 * for everything that does not need the token.
 */
export interface IInstagramAccountsRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  /** Raises `DEVICE_NAME_TAKEN`, and `INSTAGRAM_ALREADY_REGISTERED` for an
   *  account that is already a device. Returns the device id. */
  register(data: RegisterInstagramDeviceData): Promise<string>;
  /** Null when the device does not exist or is not of Instagram. */
  findCredentials(
    accountId: string,
    deviceId: string,
  ): Promise<InstagramCredentials | null>;
  updateToken(
    accountId: string,
    deviceId: string,
    token: { token: string; api: InstagramApi; expiresAt: Date | null },
  ): Promise<void>;
  delete(accountId: string, deviceId: string): Promise<void>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  findCredentialsInternal(
    deviceId: string,
  ): Promise<InstagramCredentials | null>;
  findByInstagramIdInternal(
    instagramId: string,
  ): Promise<InstagramTarget | null>;
  /** Only when it changes, and then the customer is told too (the device's
   *  event log). */
  setStatusInternal(
    deviceId: string,
    status: OfficialDeviceStatus,
    reason: string | null,
  ): Promise<void>;
  /** It works again: as it was before the problem. */
  recoverInternal(deviceId: string): Promise<void>;
  /** Meta called about this account: the webhook works. */
  markWebhookReceivedInternal(deviceId: string, now: Date): Promise<void>;
  saveHealthInternal(
    deviceId: string,
    data: { username: string },
    now: Date,
  ): Promise<void>;
  /** Saves the renewed token, unless the token was replaced since it was read
   *  (`readAt` is its `tokenChangedAt`): a token a person pasted meanwhile wins.
   *  True when saved. */
  refreshTokenInternal(
    deviceId: string,
    token: { token: string; expiresAt: Date | null },
    readAt: Date,
  ): Promise<boolean>;
  /** The devices of Instagram's own login (the only token here that Meta
   *  renews) whose token expires between `after` and `before`, the closest to
   *  its end first. */
  listExpiringTokensInternal(
    after: Date,
    before: Date,
    limit: number,
  ): Promise<InstagramCredentials[]>;
}
