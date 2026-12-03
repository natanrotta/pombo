import type {
  Device,
  CreateDeviceInput,
  CreatedDevice,
  DeviceRef,
  InstagramDevice,
  InstagramSetup,
  OfficialDevice,
  OfficialSetup,
  RegisterInstagramDeviceInput,
  RegisterOfficialDeviceInput,
  UpdateDeviceWebhooksInput,
  DeviceQr,
  DeviceGroup,
  DeviceConnectionResult,
  ConnectionLogEntry,
  PairingCode,
  WebhookDelivery,
  WebhookTestResult,
  DeviceWebhookHook,
} from "@/modules/devices/domain/entities/Device";

/**
 * Purpose-built contract rather than a generic CRUD one: the device domain is
 * non-CRUD (no pagination, `create` returns a one-time secret, `update` is
 * replaced by the webhook-only `updateWebhooks`, plus the pairing-specific
 * `connect`/`getQr`).
 */
export interface DeviceRepository {
  /** Reads take the query's `signal`, so a cancelled query aborts the request. */
  list(signal?: AbortSignal): Promise<Device[]>;
  getById(id: string, signal?: AbortSignal): Promise<Device>;
  create(input: CreateDeviceInput): Promise<CreatedDevice>;
  /** Any type. The name is unique within the account. */
  rename(id: string, name: string): Promise<Device>;
  updateWebhooks(id: string, input: UpdateDeviceWebhooksInput): Promise<Device>;
  connect(id: string): Promise<DeviceConnectionResult>;
  /** Pauses the session and keeps the pairing. */
  disconnect(id: string): Promise<DeviceConnectionResult>;
  /** Erases the pairing. */
  unlink(id: string): Promise<DeviceConnectionResult>;
  requestPairingCode(id: string, phone: string): Promise<PairingCode>;
  listConnectionLog(
    id: string,
    signal?: AbortSignal,
  ): Promise<ConnectionLogEntry[]>;
  listWebhookDeliveries(
    id: string,
    signal?: AbortSignal,
  ): Promise<WebhookDelivery[]>;
  resendWebhookDelivery(id: string, deliveryId: string): Promise<void>;
  /** POSTs a signed sample of the hook's event to its saved URL, once. */
  testWebhook(id: string, hook: DeviceWebhookHook): Promise<WebhookTestResult>;
  getQr(id: string, signal?: AbortSignal): Promise<DeviceQr>;
  listGroups(id: string, signal?: AbortSignal): Promise<DeviceGroup[]>;
  delete(device: DeviceRef): Promise<void>;

  getOfficialSetup(signal?: AbortSignal): Promise<OfficialSetup>;
  registerOfficial(input: RegisterOfficialDeviceInput): Promise<CreatedDevice>;
  /** Also for the other devices of the same WhatsApp Business Account. */
  updateOfficialToken(id: string, token: string): Promise<OfficialDevice>;

  getInstagramSetup(signal?: AbortSignal): Promise<InstagramSetup>;
  registerInstagram(
    input: RegisterInstagramDeviceInput,
  ): Promise<CreatedDevice>;
  updateInstagramToken(id: string, token: string): Promise<InstagramDevice>;
}
