import type {
  ConnectionLogEntryDTO,
  WaitingSettings,
} from "@pingo/shared-types";
import { Device, type DeviceWebhooks } from "../entity/device.entity";

export interface CreateDeviceData {
  accountId: string;
  name: string;
  webhookSecret: string;
}

/** Partial webhook update: only the provided keys are written (`null` clears,
 *  an absent key leaves it unchanged). */
export interface UpdateDeviceWebhooksData extends Partial<DeviceWebhooks> {
  /** Already sealed. */
  sealedReceiveSecret?: string | null;
  sealedWaitingSecret?: string | null;
  waiting?: { [K in keyof WaitingSettings]?: number | undefined };
}

export interface UpdateDeviceSettingsData {
  requireApproval: boolean;
}

/**
 * Registration and settings of a device. The session columns (`status` and
 * what explains it) are written only by the connector: there is no method to
 * change them here, and no cache, because a cached status would be stale the
 * moment the connector wrote a new one.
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
  findByName(accountId: string, name: string): Promise<Device | null>;
  list(accountId: string): Promise<Device[]>;
  create(data: CreateDeviceData): Promise<Device>;
  /** Setting `onWaiting` when it had no URL also starts `waitingSince`, and
   *  clearing it ends it. */
  updateWebhooks(
    accountId: string,
    id: string,
    webhooks: UpdateDeviceWebhooksData,
  ): Promise<Device>;
  updateSettings(
    accountId: string,
    id: string,
    settings: UpdateDeviceSettingsData,
  ): Promise<Device>;
  delete(accountId: string, id: string): Promise<void>;
  /** The newest `limit` status changes; empty for another account's device. */
  listConnectionLog(
    accountId: string,
    id: string,
    limit: number,
  ): Promise<ConnectionLogEntryDTO[]>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** For the webhook jobs, which only know the device id. */
  findByIdInternal(id: string): Promise<Device | null>;
  /** The devices of every account that were paired at least once or are banned,
   *  for the alerts. */
  listForAlertsInternal(): Promise<Device[]>;
  /** The connected devices with `onWaiting`, if they connected before
   *  `connectedBefore`. */
  listWaitingInternal(connectedBefore: Date): Promise<Device[]>;
  /** The devices of every account, only counted, for `/health`. */
  countInternal(): Promise<{ total: number; connected: number }>;
  /** Purges the timeline across every account. Returns how many rows left. */
  purgeConnectionLog(before: Date): Promise<number>;
}
