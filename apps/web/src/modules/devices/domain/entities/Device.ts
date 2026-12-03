/**
 * Device vocabulary for the web module. The wire contract is declared once in
 * `@pingo/shared-types` (the API types its responses with the same DTOs); these
 * aliases only give it the module's names.
 */
import type {
  ConnectionLogEntryDTO,
  DeviceConnectionResponseDTO,
  DeviceGroupDTO,
  DeviceQrResponseDTO,
  DeviceResponseDTO,
  HistorySyncDTO,
  HistorySyncProgressDTO,
  InstagramDeviceDTO,
  InstagramSetupDTO,
  InstagramLoginDTO,
  InstagramLoginSignupRequestDTO,
  InstagramSignupRequestDTO,
  MetaLoginDTO,
  OfficialSignupRequestDTO,
  SignupInstagramAccountDTO,
  SignupInstagramAccountsDTO,
  SignupNumberDTO,
  SignupNumbersDTO,
  OfficialDeviceDTO,
  OfficialSetupDTO,
  PairingCodeResponseDTO,
  RegisterDeviceRequestDTO,
  RegisterDeviceResponseDTO,
  RenameDeviceRequestDTO,
  TestWebhookRequestDTO,
  TestWebhookResponseDTO,
  UpdateDeviceWebhooksRequestDTO,
  WebhookDeliveryDTO,
  WhatsAppDeviceDTO,
} from "@pingo/shared-types";

export type {
  HistorySyncStatus,
  DeviceStatus,
  DeviceType,
  DeviceWebhookHook,
  DeviceWebhooks,
  InstagramApi,
  OfficialDeviceStatus,
} from "@pingo/shared-types";

/** Of any type. */
export type Device = DeviceResponseDTO;
/** An unofficial device: a session of the connector. */
export type WhatsAppDevice = WhatsAppDeviceDTO;
/** A number of Meta's Cloud API. */
export type OfficialDevice = OfficialDeviceDTO;
/** A professional account of Instagram. */
export type InstagramDevice = InstagramDeviceDTO;
/** A device of Meta's APIs: it has no session to pair. */
export type MetaDevice = OfficialDevice | InstagramDevice;
/** Enough to know which route acts on it. */
export type DeviceRef = Pick<Device, "id" | "type">;
/** What to paste in Meta's console. */
export type OfficialSetup = OfficialSetupDTO;
/** What to paste in Meta's console for Instagram. */
export type InstagramSetup = InstagramSetupDTO;
/** What the Facebook SDK needs to open Meta's login with a configuration. */
export type MetaLogin = MetaLoginDTO;
/** A number that a login with Facebook reaches. */
export type SignupNumber = SignupNumberDTO;
/** The numbers of a login, and the id the API keeps the login under. */
export type SignupNumbers = SignupNumbersDTO;
export type OfficialSignupInput = OfficialSignupRequestDTO;
/** A professional account that a login with Facebook reaches. */
export type SignupInstagramAccount = SignupInstagramAccountDTO;
/** The accounts of a login, and the id the API keeps the login under. */
export type SignupInstagramAccounts = SignupInstagramAccountsDTO;
export type InstagramSignupInput = InstagramSignupRequestDTO;
/** What the web needs to open Instagram's own login. */
export type InstagramLogin = InstagramLoginDTO;
export type InstagramLoginSignupInput = InstagramLoginSignupRequestDTO;
export type CreateDeviceInput = RegisterDeviceRequestDTO;
/** Returned once at registration — carries the one-time webhookSecret. */
export type CreatedDevice = RegisterDeviceResponseDTO;
export type RenameDeviceInput = RenameDeviceRequestDTO;
export type UpdateDeviceWebhooksInput = UpdateDeviceWebhooksRequestDTO;
export type ConnectionLogEntry = ConnectionLogEntryDTO;
/** A webhook that ran out of attempts. */
export type WebhookDelivery = WebhookDeliveryDTO;
export type TestWebhookInput = TestWebhookRequestDTO;
/** What the receiver answered to a sample of one hook. */
export type WebhookTestResult = TestWebhookResponseDTO;
export type PairingCode = PairingCodeResponseDTO;
export type DeviceQr = DeviceQrResponseDTO;
export type DeviceGroup = DeviceGroupDTO;
export type DeviceConnectionResult = DeviceConnectionResponseDTO;

/** An import of the WhatsApp Web history. */
export type HistorySync = HistorySyncDTO;
/** What the live stream says of an import as it moves. */
export type HistorySyncProgress = HistorySyncProgressDTO;
