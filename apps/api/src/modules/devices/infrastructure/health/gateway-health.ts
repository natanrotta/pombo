import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type {
  ConnectorHealth,
  IWhatsAppGateway,
} from "@modules/devices/domain/provider/whatsapp-gateway.interface";

export interface GatewayHealth {
  /** Without it, the counts below are only the last ones it saved. */
  connector: ConnectorHealth;
  /** `null` when the database did not answer. */
  devices: { total: number; connected: number } | null;
}

/** The route is public, so its work must not grow with the requests. */
const CACHE_MS = 5000;
let cache: { until: number; result: Promise<GatewayHealth | null> } | null =
  null;

/**
 * The connector and how many devices are connected, for `GET /api/health`.
 * `null` when WhatsApp is off. It is information, not a liveness gate:
 * restarting the API would bring neither back, because it owns no session.
 * It never throws.
 */
export function getGatewayHealth(): Promise<GatewayHealth | null> {
  if (!cache || Date.now() >= cache.until) {
    cache = { until: Date.now() + CACHE_MS, result: readHealth() };
  }
  return cache.result;
}

async function readHealth(): Promise<GatewayHealth | null> {
  const config = container.resolve<AppConfig>(DI_TOKENS.AppConfig);
  if (!config.WHATSAPP_ENABLED) return null;

  const [connector, devices] = await Promise.all([
    container
      .resolve<IWhatsAppGateway>(DI_TOKENS.WhatsAppGateway)
      .checkHealth(),
    container
      .resolve<IDevicesRepository>(DI_TOKENS.DevicesRepository)
      .countInternal()
      .catch(() => null),
  ]);
  return { connector, devices };
}
