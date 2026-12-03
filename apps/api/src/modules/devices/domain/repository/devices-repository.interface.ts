import type {
  ConnectionLogEntryDTO,
  DeviceType,
  WaitingSettings,
} from "@pingo/shared-types";
import type { InstagramDevice } from "../entity/instagram-device.entity";
import type { DeviceRef } from "../value-object/device-ref";
import { Device, type DeviceWebhooks } from "../entity/device.entity";
import type {
  AnyDevice,
  OfficialDevice,
} from "../entity/official-device.entity";

export interface CreateDeviceData {
  accountId: string;
  name: string;
  webhookSecret: string;
  /** The pairing imports the last 90 days of messages. */
  syncHistory: boolean;
}

/** Partial webhook update: only the provided keys are written (`null` clears,
 *  an absent key leaves it unchanged). */
export interface UpdateDeviceWebhooksData extends Partial<DeviceWebhooks> {
  /** Already sealed. */
  sealedReceiveSecret?: string | null;
  sealedWaitingSecret?: string | null;
  waiting?: { [K in keyof WaitingSettings]?: number | undefined };
}

/**
 * Registration and settings of a device.
 *
 * Nothing finds a device of the other type by accident. `findById` only knows
 * the unofficial ones, `findOfficial` the official ones and `findInstagram` the
 * Instagram ones: on another type they raise `DEVICE_TYPE_MISMATCH`. Only what really serves both uses `findAny`.
 *
 * The session columns (`status` and
 * what explains it) are written only by the connector: there is no method to
 * change them here, and no cache of a device, because a cached status would be
 * stale the moment the connector wrote a new one. Only `findRef` (id, account,
 * type: what never changes) is cached.
 *
 * Every request-driven method is scoped by `accountId` (R1): a device of
 * another account resolves to `null`, or raises `DEVICE_NOT_FOUND` on a write
 * (never a 403, R3).
 *
 * WARNING: a `Device` returned by a system method carries its real `accountId`,
 * but nobody checked it against a caller. Never pass it to a scoped method in
 * place of `req.auth.accountId` (confused deputy).
 */
export interface IDevicesRepository {
  // ── Tenant-scoped (request-driven, R1) ──────────────────────────────────
  findById(accountId: string, id: string): Promise<Device | null>;
  findOfficial(accountId: string, id: string): Promise<OfficialDevice | null>;
  findInstagram(accountId: string, id: string): Promise<InstagramDevice | null>;
  /** One of this type, for what serves several types with one route each. */
  findOfType(
    accountId: string,
    id: string,
    type: DeviceType,
  ): Promise<AnyDevice | null>;
  findAny(accountId: string, id: string): Promise<AnyDevice | null>;
  /** Any type, only what never changes on it: for the reads that only scope
   *  their queries by the device. Cached. */
  findRef(accountId: string, id: string): Promise<DeviceRef | null>;
  findByName(accountId: string, name: string): Promise<AnyDevice | null>;
  list(accountId: string): Promise<AnyDevice[]>;
  /** An unofficial one. `IOfficialAccountsRepository` creates the others. */
  create(data: CreateDeviceData): Promise<Device>;
  /** Setting `onWaiting` when it had no URL also starts `waitingSince`, and
   *  clearing it ends it. */
  updateWebhooks(
    accountId: string,
    id: string,
    webhooks: UpdateDeviceWebhooksData,
  ): Promise<AnyDevice>;
  /** Any type. Raises `DEVICE_NAME_TAKEN` when another device of the account
   *  has the name. */
  rename(accountId: string, id: string, name: string): Promise<AnyDevice>;
  delete(accountId: string, id: string): Promise<void>;
  /** The newest `limit` status changes; empty for another account's device. */
  listConnectionLog(
    accountId: string,
    id: string,
    limit: number,
  ): Promise<ConnectionLogEntryDTO[]>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** For the webhook jobs, which only know the device id. */
  findByIdInternal(id: string): Promise<AnyDevice | null>;
  /** For the alerts, of every account: the official and Instagram devices, and
   *  the unofficial ones that were paired at least once or are banned. */
  listForAlertsInternal(): Promise<AnyDevice[]>;
  /** The devices with `onWaiting` whose answers can leave now: the unofficial
   *  ones that connected before `connectedBefore`, and the active official and
   *  Instagram ones, which have no session. */
  listWaitingInternal(connectedBefore: Date): Promise<AnyDevice[]>;
  /** The unofficial devices of every account, only counted, for `/health`. */
  countInternal(): Promise<{ total: number; connected: number }>;
  /** Purges the timeline across every account. Returns how many rows left. */
  purgeConnectionLog(before: Date): Promise<number>;
}
