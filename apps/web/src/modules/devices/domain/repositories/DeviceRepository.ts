import type {
  Device,
  CreateDeviceInput,
  CreatedDevice,
  DeviceRef,
  InstagramDevice,
  InstagramSetup,
  InstagramSignupInput,
  OfficialDevice,
  OfficialSetup,
  MetaLoginProof,
  OfficialSignupInput,
  SignupInstagramAccounts,
  SignupNumbers,
  UpdateDeviceWebhooksInput,
  DeviceQr,
  DeviceGroup,
  DeviceConnectionResult,
  PairingCode,
  WebhookDelivery,
  WebhookTestResult,
  DeviceWebhookHook,
  HistorySync,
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
  /** Any type. Queues a new read of the device's own profile (name, about,
   *  photo); answers at once with `profile.refreshing`. */
  refreshProfile(id: string): Promise<Device>;
  /** Any type. The photo the user chose: a later profile read keeps it. */
  uploadAvatar(id: string, file: File): Promise<Device>;
  connect(id: string): Promise<DeviceConnectionResult>;
  /** Pauses the session and keeps the pairing. */
  disconnect(id: string): Promise<DeviceConnectionResult>;
  /** Erases the pairing. */
  unlink(id: string): Promise<DeviceConnectionResult>;
  requestPairingCode(id: string, phone: string): Promise<PairingCode>;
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
  /** "Sync now": the active import of the device, new or already running. */
  startHistorySync(id: string): Promise<HistorySync>;
  /** The imports of the account; `active`: only the queued and running. */
  listHistorySyncs(
    filter: { active: boolean },
    signal?: AbortSignal,
  ): Promise<HistorySync[]>;
  cancelHistorySync(syncId: string): Promise<HistorySync>;

  getOfficialSetup(signal?: AbortSignal): Promise<OfficialSetup>;
  /** The numbers that a login with Facebook reaches: what it gave is used
   *  once, and the API keeps the login under `signupId` for the pick. */
  listSignupNumbers(proof: MetaLoginProof): Promise<SignupNumbers>;
  /** A number of a login with Facebook (embedded signup). */
  signupOfficial(input: OfficialSignupInput): Promise<CreatedDevice>;
  /** What a new login with Facebook gave becomes the token, also for the
   *  other devices of the same WhatsApp Business Account. */
  updateOfficialToken(
    id: string,
    proof: MetaLoginProof,
  ): Promise<OfficialDevice>;
  /** Asks Meta now whether the number can send. Nothing checks by the clock. */
  checkOfficialHealth(id: string): Promise<OfficialDevice>;

  getInstagramSetup(signal?: AbortSignal): Promise<InstagramSetup>;
  /** Asks Meta now whether the token still reaches the account. */
  checkInstagramHealth(id: string): Promise<InstagramDevice>;
  /** The code of a new login with Facebook becomes the token. */
  updateInstagramToken(id: string, code: string): Promise<InstagramDevice>;
  /** The accounts that a login with Facebook reaches: its code is used once,
   *  and the API keeps the login under `signupId` for the pick. */
  listSignupInstagramAccounts(code: string): Promise<SignupInstagramAccounts>;
  /** An account of a login with Facebook. */
  signupInstagram(input: InstagramSignupInput): Promise<CreatedDevice>;
}
