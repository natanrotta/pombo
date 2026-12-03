import type { OfficialDeviceStatus } from "@pingo/shared-types";
import type {
  MetaHealth,
  MetaPhoneNumber,
} from "../provider/meta-cloud-api.interface";

export interface RegisterOfficialDeviceData {
  accountId: string;
  name: string;
  webhookSecret: string;
  wabaId: string;
  token: string;
  tokenExpiresAt: Date | null;
  phone: MetaPhoneNumber;
}

/** What it takes to call Meta for a device. */
export interface OfficialCredentials {
  deviceId: string;
  officialAccountId: string;
  wabaId: string;
  phoneNumberId: string;
  status: OfficialDeviceStatus;
  /** Null when it was sealed with another key. */
  token: string | null;
  /** Null when it does not expire. */
  tokenExpiresAt: Date | null;
  /** When the token was saved, renewed, or last tried to. */
  tokenCheckedAt: Date;
}

/** A WABA of the account, and its devices. */
export interface OfficialAccountSummary {
  officialAccountId: string;
  wabaId: string;
  deviceIds: string[];
}

/** A device, found by what Meta calls it. */
export interface OfficialTarget {
  accountId: string;
  deviceId: string;
}

/**
 * The official devices, their WhatsApp Business Accounts and the tokens. The
 * token is sealed here and opened here: nothing else sees the sealed one.
 *
 * `IDevicesRepository` reads an official device for everything that does not
 * need the token.
 */
export interface IOfficialAccountsRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  /** Creates the device and, unless this account already has it, its WABA. With
   *  one, the new token becomes the token of every device of that WABA. Raises
   *  `DEVICE_NAME_TAKEN` and, for a number or a WABA of somebody else,
   *  `OFFICIAL_ALREADY_REGISTERED`. Returns the device id. */
  register(data: RegisterOfficialDeviceData): Promise<string>;
  /** Null when the device does not exist or is not official. */
  findCredentials(
    accountId: string,
    deviceId: string,
  ): Promise<OfficialCredentials | null>;
  /** Every device of the WABA that only waited for a token works again. */
  updateToken(
    accountId: string,
    officialAccountId: string,
    token: string,
    expiresAt: Date | null,
  ): Promise<void>;
  /** Deletes the device and, with its last one, the WABA. Returns whether the
   *  WABA is gone. */
  delete(accountId: string, deviceId: string): Promise<boolean>;
  /** Every WABA of the account. */
  listAccounts(accountId: string): Promise<OfficialAccountSummary[]>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  findCredentialsInternal(
    deviceId: string,
  ): Promise<OfficialCredentials | null>;
  /** With any device of the WABA: they share the token. */
  findAccountCredentialsInternal(
    officialAccountId: string,
  ): Promise<OfficialCredentials | null>;
  findByPhoneNumberInternal(
    phoneNumberId: string,
  ): Promise<OfficialTarget | null>;
  findAccountByWabaInternal(wabaId: string): Promise<string | null>;
  /** Only when it changes, and then the customer is told too (the device's
   *  event log). */
  setStatusInternal(
    deviceIds: string[],
    status: OfficialDeviceStatus,
    reason: string | null,
  ): Promise<void>;
  /** It works again: as it was before the problem. */
  recoverInternal(deviceId: string): Promise<void>;
  /** A token that Meta renewed or, with `null`, an attempt that gave none:
   *  either way the next attempt waits. False when the token changed since
   *  `readAt`, and then nothing is saved. */
  renewTokenInternal(
    officialAccountId: string,
    renewed: { token: string; expiresAt: Date | null } | null,
    readAt: Date,
  ): Promise<boolean>;
  /** The devices that use the same token. */
  listSiblingsInternal(deviceId: string): Promise<string[]>;
  /** Meta called about this number: the webhook works. */
  markWebhookReceivedInternal(deviceId: string, now: Date): Promise<void>;
  saveHealthInternal(
    deviceId: string,
    health: MetaHealth,
    now: Date,
  ): Promise<void>;
  /** The devices that were not checked since `before`. They then count as
   *  checked. */
  claimHealthChecksInternal(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<string[]>;
  /** Something changed at Meta: check the devices of this WABA now. */
  requestHealthChecksInternal(wabaId: string): Promise<void>;
  existsInternal(deviceId: string): Promise<boolean>;
}
