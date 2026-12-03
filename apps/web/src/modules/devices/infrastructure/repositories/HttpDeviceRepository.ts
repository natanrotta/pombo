import { httpClient } from "@/core/http/httpClient";
import type { DeviceRepository } from "@/modules/devices/domain/repositories/DeviceRepository";
import type {
  Device,
  CreateDeviceInput,
  CreatedDevice,
  DeviceRef,
  InstagramDevice,
  InstagramSetup,
  InstagramLoginSignupInput,
  InstagramSignupInput,
  OfficialDevice,
  OfficialSetup,
  OfficialSignupInput,
  SignupInstagramAccount,
  SignupNumber,
  RegisterInstagramDeviceInput,
  RegisterOfficialDeviceInput,
  RenameDeviceInput,
  UpdateDeviceWebhooksInput,
  DeviceQr,
  DeviceGroup,
  DeviceConnectionResult,
  ConnectionLogEntry,
  PairingCode,
  WebhookDelivery,
  WebhookTestResult,
  DeviceWebhookHook,
  TestWebhookInput,
  HistorySync,
} from "@/modules/devices/domain/entities/Device";

// The httpClient response interceptor unwraps `{ ok, data }` → each call
// resolves to the inner `data` directly.
export class HttpDeviceRepository implements DeviceRepository {
  list(signal?: AbortSignal): Promise<Device[]> {
    return httpClient.get<never, Device[]>("/devices", { signal });
  }

  getById(id: string, signal?: AbortSignal): Promise<Device> {
    return httpClient.get<never, Device>(`/devices/${id}`, { signal });
  }

  create(input: CreateDeviceInput): Promise<CreatedDevice> {
    return httpClient.post<CreateDeviceInput, CreatedDevice>("/devices", input);
  }

  rename(id: string, name: string): Promise<Device> {
    return httpClient.patch<RenameDeviceInput, Device>(`/devices/${id}`, {
      name,
    });
  }

  updateWebhooks(
    id: string,
    input: UpdateDeviceWebhooksInput,
  ): Promise<Device> {
    return httpClient.patch<UpdateDeviceWebhooksInput, Device>(
      `/devices/${id}/webhooks`,
      input,
    );
  }

  refreshProfile(id: string): Promise<Device> {
    return httpClient.post<never, Device>(`/devices/${id}/profile-refresh`);
  }

  uploadAvatar(id: string, file: File): Promise<Device> {
    const formData = new FormData();
    formData.append("file", file);
    return httpClient.post<never, Device>(`/devices/${id}/avatar`, formData);
  }

  connect(id: string): Promise<DeviceConnectionResult> {
    return httpClient.post<never, DeviceConnectionResult>(
      `/devices/${id}/connect`,
    );
  }

  disconnect(id: string): Promise<DeviceConnectionResult> {
    return httpClient.post<never, DeviceConnectionResult>(
      `/devices/${id}/disconnect`,
    );
  }

  unlink(id: string): Promise<DeviceConnectionResult> {
    return httpClient.post<never, DeviceConnectionResult>(
      `/devices/${id}/unlink`,
    );
  }

  requestPairingCode(id: string, phone: string): Promise<PairingCode> {
    return httpClient.post<{ phone: string }, PairingCode>(
      `/devices/${id}/pairing-code`,
      { phone },
    );
  }

  listConnectionLog(
    id: string,
    signal?: AbortSignal,
  ): Promise<ConnectionLogEntry[]> {
    return httpClient.get<never, ConnectionLogEntry[]>(
      `/devices/${id}/connection-log`,
      { signal },
    );
  }

  listWebhookDeliveries(
    id: string,
    signal?: AbortSignal,
  ): Promise<WebhookDelivery[]> {
    return httpClient.get<never, WebhookDelivery[]>(
      `/devices/${id}/webhook-deliveries`,
      { signal },
    );
  }

  resendWebhookDelivery(id: string, deliveryId: string): Promise<void> {
    return httpClient.post<never, void>(
      `/devices/${id}/webhook-deliveries/${deliveryId}/resend`,
    );
  }

  testWebhook(id: string, hook: DeviceWebhookHook): Promise<WebhookTestResult> {
    return httpClient.post<TestWebhookInput, WebhookTestResult>(
      `/devices/${id}/webhooks/test`,
      { hook },
    );
  }

  getQr(id: string, signal?: AbortSignal): Promise<DeviceQr> {
    return httpClient.get<never, DeviceQr>(`/devices/${id}/qr`, { signal });
  }

  listGroups(id: string, signal?: AbortSignal): Promise<DeviceGroup[]> {
    return httpClient.get<never, DeviceGroup[]>(`/devices/${id}/groups`, {
      signal,
    });
  }

  delete({ id, type }: DeviceRef): Promise<void> {
    return httpClient.delete<never, void>(DELETE_ROUTES[type](id));
  }

  startHistorySync(id: string): Promise<HistorySync> {
    return httpClient.post<never, HistorySync>(`/devices/${id}/history-sync`);
  }

  listHistorySyncs(
    filter: { active: boolean },
    signal?: AbortSignal,
  ): Promise<HistorySync[]> {
    return httpClient.get<never, HistorySync[]>("/history-syncs", {
      params: filter.active ? { active: "true" } : {},
      signal,
    });
  }

  cancelHistorySync(syncId: string): Promise<HistorySync> {
    return httpClient.post<never, HistorySync>(
      `/history-syncs/${syncId}/cancel`,
    );
  }

  getOfficialSetup(signal?: AbortSignal): Promise<OfficialSetup> {
    return httpClient.get<never, OfficialSetup>("/official/setup", { signal });
  }

  registerOfficial(input: RegisterOfficialDeviceInput): Promise<CreatedDevice> {
    return httpClient.post<RegisterOfficialDeviceInput, CreatedDevice>(
      "/official/devices",
      input,
      // The API asks Meta several things first, and only this answer has the
      // secret.
      { timeout: 120_000 },
    );
  }

  listSignupNumbers(accessToken: string): Promise<SignupNumber[]> {
    return httpClient.post<{ accessToken: string }, SignupNumber[]>(
      "/official/signup/numbers",
      { accessToken },
      { timeout: 60_000 },
    );
  }

  signupOfficial(input: OfficialSignupInput): Promise<CreatedDevice> {
    return httpClient.post<OfficialSignupInput, CreatedDevice>(
      "/official/signup",
      input,
      // Exchanges the login and asks Meta several things; only this answer
      // has the secret.
      { timeout: 120_000 },
    );
  }

  updateOfficialToken(id: string, token: string): Promise<OfficialDevice> {
    return httpClient.patch<{ token: string }, OfficialDevice>(
      `/official/devices/${id}/credentials`,
      { token },
    );
  }

  getInstagramSetup(signal?: AbortSignal): Promise<InstagramSetup> {
    return httpClient.get<never, InstagramSetup>("/instagram/setup", {
      signal,
    });
  }

  registerInstagram(
    input: RegisterInstagramDeviceInput,
  ): Promise<CreatedDevice> {
    return httpClient.post<RegisterInstagramDeviceInput, CreatedDevice>(
      "/instagram/devices",
      input,
      // The API asks Meta about the account first, and only this answer has
      // the secret.
      { timeout: 120_000 },
    );
  }

  listSignupInstagramAccounts(
    accessToken: string,
  ): Promise<SignupInstagramAccount[]> {
    return httpClient.post<{ accessToken: string }, SignupInstagramAccount[]>(
      "/instagram/signup/accounts",
      { accessToken },
      { timeout: 60_000 },
    );
  }

  signupInstagram(input: InstagramSignupInput): Promise<CreatedDevice> {
    return httpClient.post<InstagramSignupInput, CreatedDevice>(
      "/instagram/signup",
      input,
      { timeout: 120_000 },
    );
  }

  signupInstagramLogin(
    input: InstagramLoginSignupInput,
  ): Promise<CreatedDevice> {
    return httpClient.post<InstagramLoginSignupInput, CreatedDevice>(
      "/instagram/signup/instagram-login",
      input,
      { timeout: 120_000 },
    );
  }

  updateInstagramToken(id: string, token: string): Promise<InstagramDevice> {
    return httpClient.patch<{ token: string }, InstagramDevice>(
      `/instagram/devices/${id}/credentials`,
      { token },
    );
  }
}

/** Each type is deleted by its own module of the API. */
const DELETE_ROUTES: Record<DeviceRef["type"], (id: string) => string> = {
  WHATSAPP: (id) => `/devices/${id}`,
  WHATSAPP_OFFICIAL: (id) => `/official/devices/${id}`,
  INSTAGRAM: (id) => `/instagram/devices/${id}`,
};
