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
  PairingCodeResponseDTO,
  RegisterDeviceRequestDTO,
  RegisterDeviceResponseDTO,
  UpdateDeviceSettingsRequestDTO,
  UpdateDeviceWebhooksRequestDTO,
  WebhookDeliveryDTO,
} from "@pingo/shared-types";

export type { DeviceStatus, DeviceWebhooks } from "@pingo/shared-types";

export type Device = DeviceResponseDTO;
export type CreateDeviceInput = RegisterDeviceRequestDTO;
/** Returned once at registration — carries the one-time webhookSecret. */
export type CreatedDevice = RegisterDeviceResponseDTO;
export type UpdateDeviceWebhooksInput = UpdateDeviceWebhooksRequestDTO;
export type UpdateDeviceSettingsInput = UpdateDeviceSettingsRequestDTO;
export type ConnectionLogEntry = ConnectionLogEntryDTO;
/** A webhook that ran out of attempts. */
export type WebhookDelivery = WebhookDeliveryDTO;
export type PairingCode = PairingCodeResponseDTO;
export type DeviceQr = DeviceQrResponseDTO;
export type DeviceGroup = DeviceGroupDTO;
export type DeviceConnectionResult = DeviceConnectionResponseDTO;
