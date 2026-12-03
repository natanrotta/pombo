import { inject, injectable } from "tsyringe";
import type { DeviceGroupDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type {
  ConnectorHealth,
  DownloadedMedia,
  HistoryRequest,
  IWhatsAppGateway,
  OwnProfile,
  ReadReceiptOf,
  ResolvedRecipient,
} from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import {
  type AppError,
  BadRequestError,
  ConflictError,
  GoneError,
  NotFoundError,
  ServiceUnavailableError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

// A bit above the connector's own limits, so its error is the one that arrives.
const REQUEST_TIMEOUT_MS = 50_000;
const MEDIA_TIMEOUT_MS = 125_000;
const HEALTH_TIMEOUT_MS = 2000;

const toError = (code: string): AppError => {
  switch (code) {
    case "not_connected":
      return new ServiceUnavailableError(
        "The device is not connected",
        undefined,
        ErrorCodes.DEVICE_OFFLINE,
      );
    case "already_connected":
      return new ConflictError(
        "The device is already connected",
        undefined,
        ErrorCodes.DEVICE_ALREADY_CONNECTED,
      );
    case "already_paired":
      return new ConflictError(
        "The device is already paired",
        undefined,
        ErrorCodes.DEVICE_ALREADY_PAIRED,
      );
    case "temporarily_banned":
      return new ConflictError(
        "The number is temporarily banned",
        undefined,
        ErrorCodes.DEVICE_TEMP_BANNED,
      );
    case "not_found":
      return new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    case "invalid_request":
      return new BadRequestError(
        "The connector refused the request",
        undefined,
        ErrorCodes.BAD_REQUEST,
      );
    case "invalid_phone":
      return new BadRequestError(
        "Invalid phone number",
        undefined,
        ErrorCodes.INVALID_PHONE,
      );
    case "pairing_unavailable":
      return new ServiceUnavailableError(
        "WhatsApp did not start the pairing in time",
        undefined,
        ErrorCodes.PAIRING_UNAVAILABLE,
      );
    case "media_unavailable":
      return new GoneError(
        "The media is no longer available",
        undefined,
        ErrorCodes.MEDIA_UNAVAILABLE,
      );
    case "media_too_large":
      return new BadRequestError(
        "The media is too large",
        undefined,
        ErrorCodes.MEDIA_TOO_LARGE,
      );
    case "whatsapp_error":
      return new ServiceUnavailableError(
        "WhatsApp did not complete the request",
        undefined,
        ErrorCodes.WHATSAPP_REQUEST_FAILED,
      );
    default:
      return unavailable();
  }
};

const unavailable = (): AppError =>
  new ServiceUnavailableError(
    "The WhatsApp connector is unavailable",
    undefined,
    ErrorCodes.CONNECTOR_UNAVAILABLE,
  );

/** Talks to apps/connector, the service that owns the sessions. */
@injectable()
export class ConnectorWhatsAppGateway implements IWhatsAppGateway {
  constructor(
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  isEnabled(): boolean {
    return true;
  }

  async checkHealth(): Promise<ConnectorHealth> {
    try {
      const response = await this.fetch("/v1/status", {
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });
      await response.body?.cancel();
      if (response.status === 401) return "unauthorized";
      return response.ok ? "up" : "down";
    } catch {
      return "down";
    }
  }

  async connect(deviceId: string): Promise<void> {
    await this.call("POST", deviceId, "connect");
  }

  async pause(deviceId: string): Promise<void> {
    await this.call("POST", deviceId, "pause");
  }

  async logout(deviceId: string): Promise<void> {
    await this.call("POST", deviceId, "logout");
  }

  async getQr(deviceId: string): Promise<string | null> {
    const { qr } = await this.json<{ qr: string | null }>(
      this.call("GET", deviceId, "pairing"),
    );
    return qr;
  }

  async requestPairingCode(deviceId: string, phone: string): Promise<string> {
    const { code } = await this.json<{ code: string }>(
      this.call("POST", deviceId, "pairing-code", { phone }),
    );
    return code;
  }

  async listGroups(deviceId: string): Promise<DeviceGroupDTO[]> {
    const { groups } = await this.json<{ groups: DeviceGroupDTO[] }>(
      this.call("GET", deviceId, "groups"),
    );
    return groups;
  }

  async resolveRecipient(
    deviceId: string,
    phone: string,
  ): Promise<ResolvedRecipient | null> {
    const result = await this.json<{
      exists: boolean;
      jid?: string;
      phone?: string;
    }>(this.call("POST", deviceId, "resolve", { phone }));
    return result.exists && result.jid
      ? { jid: result.jid, phone: result.phone ?? null }
      : null;
  }

  async sendReadReceipts(
    deviceId: string,
    chatJid: string,
    messages: ReadReceiptOf[],
  ): Promise<void> {
    await this.json<{ sent: number }>(
      this.call("POST", deviceId, "read", {
        chatJid,
        messages: messages.map(({ waMessageId, senderJid }) => ({
          id: waMessageId,
          sender: senderJid ?? "",
        })),
      }),
    );
  }

  async downloadMedia(
    deviceId: string,
    messageId: string,
  ): Promise<DownloadedMedia> {
    const response = await this.call(
      "GET",
      deviceId,
      `media/${encodeURIComponent(messageId)}`,
      undefined,
      MEDIA_TIMEOUT_MS,
    );
    try {
      return {
        data: Buffer.from(await response.arrayBuffer()),
        mimeType:
          header(response, "x-media-type") || "application/octet-stream",
        fileName: header(response, "x-media-name") || null,
      };
    } catch (error) {
      throw this.networkError(error, "media");
    }
  }

  async fetchAvatar(
    deviceId: string,
    jid: string,
  ): Promise<DownloadedMedia | null> {
    const response = await this.call(
      "POST",
      deviceId,
      "avatar",
      { jid },
      MEDIA_TIMEOUT_MS,
    );
    return this.photo(response, "avatar");
  }

  async fetchOwnProfile(deviceId: string): Promise<OwnProfile> {
    const profile = await this.json<{
      phone?: string;
      name?: string;
      about?: string;
    }>(this.call("GET", deviceId, "me"));
    return {
      phone: profile.phone ?? "",
      name: profile.name || null,
      about: profile.about || null,
    };
  }

  async fetchOwnAvatar(deviceId: string): Promise<DownloadedMedia | null> {
    const response = await this.call(
      "GET",
      deviceId,
      "me/avatar",
      undefined,
      MEDIA_TIMEOUT_MS,
    );
    return this.photo(response, "me/avatar");
  }

  /** A photo of the connector, or null for its 204. */
  private async photo(
    response: Response,
    action: string,
  ): Promise<DownloadedMedia | null> {
    if (response.status === 204) return null;
    try {
      return {
        data: Buffer.from(await response.arrayBuffer()),
        mimeType:
          header(response, "x-media-type") || "application/octet-stream",
        fileName: null,
      };
    } catch (error) {
      throw this.networkError(error, action);
    }
  }

  async requestHistory(
    deviceId: string,
    chatJid: string,
    count: number,
  ): Promise<HistoryRequest> {
    const answer = await this.json<{
      requested: boolean;
      oldestAt?: string | null;
    }>(this.call("POST", deviceId, "history", { chatJid, count }));
    return {
      requested: answer.requested,
      oldestAt: answer.oldestAt ? new Date(answer.oldestAt) : null,
    };
  }

  private fetch(path: string, init: RequestInit): Promise<Response> {
    return fetch(new URL(path, this.config.CONNECTOR_URL), {
      ...init,
      headers: {
        Authorization: `Bearer ${this.config.CONNECTOR_TOKEN ?? ""}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      // The token must never follow a redirect to another host.
      redirect: "error",
    });
  }

  private async call(
    method: "GET" | "POST",
    deviceId: string,
    action: string,
    body?: unknown,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<Response> {
    const path = `/v1/sessions/${encodeURIComponent(deviceId)}/${action}`;
    let response: Response;
    try {
      response = await this.fetch(path, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw this.networkError(error, action);
    }
    if (response.ok) return response;

    const failure = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    const code = failure?.error ?? "unknown";
    if (response.status === 401) {
      this.logger.error(
        {},
        "the connector refused our token: CONNECTOR_TOKEN differs between the two services",
      );
    }
    throw toError(code);
  }

  private async json<T>(pending: Promise<Response>): Promise<T> {
    const response = await pending;
    try {
      return (await response.json()) as T;
    } catch (error) {
      throw this.networkError(error, "response");
    }
  }

  /** Logs the kind of failure only: its message can have the URL. */
  private networkError(error: unknown, action: string): AppError {
    this.logger.error(
      {
        // A media path ends with a message id, which is not worth logging.
        action: action.split("/")[0],
        kind: error instanceof Error ? error.name : "unknown",
      },
      "the connector did not answer",
    );
    return unavailable();
  }
}

const header = (response: Response, name: string): string => {
  const value = response.headers.get(name) ?? "";
  try {
    // Go's url.QueryEscape writes a space as "+".
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return "";
  }
};
