import type {
  ConnectionLogEntryDTO,
  DeviceType,
  WaitingSettings,
} from "@pingo/shared-types";
import {
  InstagramDevice,
  type InstagramDeviceProps,
} from "@modules/devices/domain/entity/instagram-device.entity";
import {
  type BaseDeviceProps,
  Device,
  type DeviceProps,
} from "@modules/devices/domain/entity/device.entity";
import {
  type AnyDevice,
  OfficialDevice,
  type OfficialDeviceProps,
} from "@modules/devices/domain/entity/official-device.entity";
import {
  IDevicesRepository,
  CreateDeviceData,
  UpdateDeviceWebhooksData,
} from "@modules/devices/domain/repository/devices-repository.interface";
import type { DeviceRef } from "@modules/devices/domain/value-object/device-ref";
import { ConflictError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  makeDevice,
  makeInstagramDevice,
  makeOfficialDevice,
} from "./device.factory";

/**
 * In-memory `IDevicesRepository` for specs. It enforces what the database does:
 * names unique per account, and other accounts' devices invisible. `patch` plays
 * the connector, the only writer of the session columns.
 */
export class InMemoryDevicesRepository implements IDevicesRepository {
  private readonly devices = new Map<string, DeviceProps>();
  private readonly officials = new Map<string, OfficialDeviceProps>();
  private readonly instagrams = new Map<string, InstagramDeviceProps>();
  readonly connectionLog: (ConnectionLogEntryDTO & { deviceId: string })[] = [];

  /** Adds a device with any state, and returns it. */
  seed(overrides: Partial<DeviceProps> = {}): Device {
    const device = makeDevice(overrides);
    const props: DeviceProps = {
      ...(device as unknown as { props: DeviceProps }).props,
    };
    this.devices.set(props.id, props);
    return new Device(props);
  }

  seedOfficial(overrides: Partial<OfficialDeviceProps> = {}): OfficialDevice {
    const device = makeOfficialDevice(overrides);
    this.officials.set(
      device.id,
      (device as unknown as { props: OfficialDeviceProps }).props,
    );
    return device;
  }

  seedInstagram(
    overrides: Partial<InstagramDeviceProps> = {},
  ): InstagramDevice {
    const device = makeInstagramDevice(overrides);
    this.instagrams.set(
      device.id,
      (device as unknown as { props: InstagramDeviceProps }).props,
    );
    return device;
  }

  patch(id: string, changes: Partial<DeviceProps>): void {
    this.devices.set(id, { ...this.devices.get(id)!, ...changes });
  }

  async findById(accountId: string, id: string): Promise<Device | null> {
    const device = await this.findAny(accountId, id);
    if (device && device.type !== "WHATSAPP") throw this.wrongType();
    return device;
  }

  async findOfficial(
    accountId: string,
    id: string,
  ): Promise<OfficialDevice | null> {
    const device = await this.findAny(accountId, id);
    if (device && device.type !== "WHATSAPP_OFFICIAL") throw this.wrongType();
    return device;
  }

  async findInstagram(
    accountId: string,
    id: string,
  ): Promise<InstagramDevice | null> {
    const device = await this.findAny(accountId, id);
    if (device && device.type !== "INSTAGRAM") throw this.wrongType();
    return device;
  }

  async findOfType(
    accountId: string,
    id: string,
    type: DeviceType,
  ): Promise<AnyDevice | null> {
    const device = await this.findAny(accountId, id);
    if (device && device.type !== type) throw this.wrongType();
    return device;
  }

  async findAny(accountId: string, id: string): Promise<AnyDevice | null> {
    const device = await this.findByIdInternal(id);
    return device?.accountId === accountId ? device : null;
  }

  async findRef(accountId: string, id: string): Promise<DeviceRef | null> {
    const device = await this.findAny(accountId, id);
    return device && { id: device.id, accountId, type: device.type };
  }

  async findByName(accountId: string, name: string): Promise<AnyDevice | null> {
    const devices = await this.list(accountId);
    return devices.find((device) => device.name === name) ?? null;
  }

  async list(accountId: string): Promise<AnyDevice[]> {
    return [
      ...this.sorted(),
      ...[...this.officials.values()].map((props) => new OfficialDevice(props)),
      ...this.instagramDevices(),
    ].filter((device) => device.accountId === accountId);
  }

  async findByIdInternal(id: string): Promise<AnyDevice | null> {
    const official = this.officials.get(id);
    if (official) return new OfficialDevice(official);
    const instagram = this.instagrams.get(id);
    if (instagram) return new InstagramDevice(instagram);
    const props = this.devices.get(id);
    return props ? new Device(props) : null;
  }

  async listForAlertsInternal(): Promise<AnyDevice[]> {
    return [
      ...this.sorted().filter(
        ({ identifier, status }) =>
          identifier !== null ||
          status === "BANNED" ||
          status === "TEMP_BANNED",
      ),
      ...[...this.officials.values()].map((props) => new OfficialDevice(props)),
      ...this.instagramDevices(),
    ];
  }

  async listWaitingInternal(connectedBefore: Date): Promise<AnyDevice[]> {
    return [
      ...this.sorted().filter(
        ({ isConnected, lastConnectedAt }) =>
          isConnected &&
          lastConnectedAt !== null &&
          lastConnectedAt <= connectedBefore,
      ),
      ...[...this.officials.values()]
        .map((props) => new OfficialDevice(props))
        .filter(({ status }) => status === "ACTIVE"),
      ...this.instagramDevices().filter(({ status }) => status === "ACTIVE"),
    ].filter(
      ({ webhooks, waitingSince }) =>
        webhooks.onWaiting !== null && waitingSince !== null,
    );
  }

  async countInternal(): Promise<{ total: number; connected: number }> {
    const all = this.sorted();
    return {
      total: all.length,
      connected: all.filter((device) => device.isConnected).length,
    };
  }

  private instagramDevices(): InstagramDevice[] {
    return [...this.instagrams.values()].map(
      (props) => new InstagramDevice(props),
    );
  }

  private sorted(): Device[] {
    return [...this.devices.values()]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((props) => new Device(props));
  }

  async create(data: CreateDeviceData): Promise<Device> {
    if (await this.findByName(data.accountId, data.name)) {
      throw new ConflictError(
        "A device with this name already exists",
        undefined,
        ErrorCodes.DEVICE_NAME_TAKEN,
      );
    }
    return this.seed({ ...data, createdAt: new Date() });
  }

  async updateWebhooks(
    accountId: string,
    id: string,
    webhooks: UpdateDeviceWebhooksData,
  ): Promise<AnyDevice> {
    const { sealedReceiveSecret, sealedWaitingSecret, waiting, ...urls } =
      webhooks;
    const provided = Object.fromEntries(
      Object.entries(urls).filter(([, url]) => url !== undefined),
    );
    const change = (props: BaseDeviceProps) => ({
      webhooks: { ...props.webhooks, ...provided },
      waiting: { ...props.waiting, ...(waiting as Partial<WaitingSettings>) },
      ...(sealedWaitingSecret !== undefined && { sealedWaitingSecret }),
      ...(urls.onWaiting === null && { waitingSince: null }),
      ...(urls.onWaiting &&
        props.webhooks.onWaiting === null && { waitingSince: new Date() }),
      ...(sealedReceiveSecret !== undefined && { sealedReceiveSecret }),
    });
    const official = this.officials.get(id);
    if (official?.accountId === accountId) {
      const changed: OfficialDeviceProps = { ...official, ...change(official) };
      this.officials.set(id, changed);
      return new OfficialDevice(changed);
    }
    const instagram = this.instagrams.get(id);
    if (instagram?.accountId === accountId) {
      const changed = { ...instagram, ...change(instagram) };
      this.instagrams.set(id, changed);
      return new InstagramDevice(changed);
    }
    this.patch(id, change(this.owned(accountId, id)));
    return new Device(this.devices.get(id)!);
  }

  async rename(
    accountId: string,
    id: string,
    name: string,
  ): Promise<AnyDevice> {
    const device = await this.findAny(accountId, id);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    const other = await this.findByName(accountId, name);
    if (other && other.id !== id) {
      throw new ConflictError(
        "A device with this name already exists",
        undefined,
        ErrorCodes.DEVICE_NAME_TAKEN,
      );
    }
    const renameIn = <P extends { name: string }>(store: Map<string, P>) => {
      const props = store.get(id);
      if (props) store.set(id, { ...props, name });
    };
    renameIn(this.devices);
    renameIn(this.officials);
    renameIn(this.instagrams);
    return (await this.findAny(accountId, id))!;
  }

  async delete(accountId: string, id: string): Promise<void> {
    if (this.officials.get(id)?.accountId === accountId) {
      this.officials.delete(id);
      return;
    }
    if (this.instagrams.get(id)?.accountId === accountId) {
      this.instagrams.delete(id);
      return;
    }
    this.owned(accountId, id);
    this.devices.delete(id);
  }

  async listConnectionLog(
    accountId: string,
    id: string,
    limit: number,
  ): Promise<ConnectionLogEntryDTO[]> {
    if (this.devices.get(id)?.accountId !== accountId) return [];
    return this.connectionLog
      .filter((entry) => entry.deviceId === id)
      .slice(0, limit);
  }

  async purgeConnectionLog(): Promise<number> {
    return 0;
  }

  private wrongType(): ConflictError {
    return new ConflictError(
      "This operation is not for this type of device",
      undefined,
      ErrorCodes.DEVICE_TYPE_MISMATCH,
    );
  }

  private owned(accountId: string, id: string): DeviceProps {
    const props = this.devices.get(id);
    if (props?.accountId !== accountId) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    return props;
  }
}
