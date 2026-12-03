import { inject, injectable } from "tsyringe";
import {
  DEVICE_TYPES,
  type ConnectionLogEntryDTO,
  type DeviceType,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { deviceRefCacheKey } from "@modules/devices/application/service/device-ref-cache";
import type { Device } from "@modules/devices/domain/entity/device.entity";
import type { InstagramDevice } from "@modules/devices/domain/entity/instagram-device.entity";
import type {
  AnyDevice,
  OfficialDevice,
} from "@modules/devices/domain/entity/official-device.entity";
import type {
  CreateDeviceData,
  IDevicesRepository,
  UpdateDeviceWebhooksData,
} from "@modules/devices/domain/repository/devices-repository.interface";
import type { DeviceRef } from "@modules/devices/domain/value-object/device-ref";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import {
  type CacheCodec,
  invalidateCache,
  withCache,
} from "@shared/util/with-cache";
import { PrismaDevicesRepository } from "./prisma-devices.repository";

const refCodec: CacheCodec<DeviceRef> = {
  serialize: ({ id, accountId, type }): DeviceRef => ({ id, accountId, type }),
  deserialize: (raw): DeviceRef => {
    const ref = raw as Partial<DeviceRef>;
    if (
      typeof ref.id !== "string" ||
      typeof ref.accountId !== "string" ||
      !DEVICE_TYPES.includes(ref.type as DeviceType)
    ) {
      throw new Error("Not a device ref"); // withCache reloads it
    }
    return { id: ref.id, accountId: ref.accountId, type: ref.type! };
  },
};

/**
 * Read-aside cache over `PrismaDevicesRepository` (BASELINE R8). Caches only
 * `findRef` (`device-ref:{id}`): the scope check that opens every page of a
 * chat, every read receipt and every request of the public API, otherwise a
 * join of five tables. A ref never changes while the device exists, so the
 * only write that evicts it is the deletion (here, and in the official and
 * Instagram deletions, which go through their own repositories). The device
 * itself is never cached: its status is written by the connector.
 *
 * The entry is keyed by id alone, so a hit is checked against the caller's
 * account (R1): another account's device is not found. Fail-open.
 */
@injectable()
export class CachedDevicesRepository implements IDevicesRepository {
  constructor(
    @inject(PrismaDevicesRepository)
    private readonly inner: IDevicesRepository,
    @inject(DI_TOKENS.CacheProvider)
    private readonly cache: ICacheProvider,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
  ) {}

  async findRef(accountId: string, id: string): Promise<DeviceRef | null> {
    const ref = await withCache(
      this.cache,
      deviceRefCacheKey(id),
      this.config.CACHE_ENTITY_TTL_SECONDS,
      () => this.inner.findRef(accountId, id),
      refCodec,
    );
    // The tenant scope on a hit: never remove it.
    return ref?.accountId === accountId ? ref : null;
  }

  async delete(accountId: string, id: string): Promise<void> {
    await this.inner.delete(accountId, id);
    await invalidateCache(this.cache, deviceRefCacheKey(id));
  }

  // ── Uncached (delegate): they carry the status, or change no ref ─────────

  findById(accountId: string, id: string): Promise<Device | null> {
    return this.inner.findById(accountId, id);
  }

  findOfficial(accountId: string, id: string): Promise<OfficialDevice | null> {
    return this.inner.findOfficial(accountId, id);
  }

  findInstagram(
    accountId: string,
    id: string,
  ): Promise<InstagramDevice | null> {
    return this.inner.findInstagram(accountId, id);
  }

  findOfType(
    accountId: string,
    id: string,
    type: DeviceType,
  ): Promise<AnyDevice | null> {
    return this.inner.findOfType(accountId, id, type);
  }

  findAny(accountId: string, id: string): Promise<AnyDevice | null> {
    return this.inner.findAny(accountId, id);
  }

  findByName(accountId: string, name: string): Promise<AnyDevice | null> {
    return this.inner.findByName(accountId, name);
  }

  list(accountId: string): Promise<AnyDevice[]> {
    return this.inner.list(accountId);
  }

  // A new id was never asked for, so nothing to evict.
  create(data: CreateDeviceData): Promise<Device> {
    return this.inner.create(data);
  }

  updateWebhooks(
    accountId: string,
    id: string,
    webhooks: UpdateDeviceWebhooksData,
  ): Promise<AnyDevice> {
    return this.inner.updateWebhooks(accountId, id, webhooks);
  }

  rename(accountId: string, id: string, name: string): Promise<AnyDevice> {
    return this.inner.rename(accountId, id, name);
  }

  listConnectionLog(
    accountId: string,
    id: string,
    limit: number,
  ): Promise<ConnectionLogEntryDTO[]> {
    return this.inner.listConnectionLog(accountId, id, limit);
  }

  findByIdInternal(id: string): Promise<AnyDevice | null> {
    return this.inner.findByIdInternal(id);
  }

  listForAlertsInternal(): Promise<AnyDevice[]> {
    return this.inner.listForAlertsInternal();
  }

  listWaitingInternal(connectedBefore: Date): Promise<AnyDevice[]> {
    return this.inner.listWaitingInternal(connectedBefore);
  }

  countInternal(): Promise<{ total: number; connected: number }> {
    return this.inner.countInternal();
  }

  purgeConnectionLog(before: Date): Promise<number> {
    return this.inner.purgeConnectionLog(before);
  }
}
