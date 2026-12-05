import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { PrismaDevicesRepository } from "@modules/devices/infrastructure/repository/prisma-devices.repository";
import { CachedDevicesRepository } from "@modules/devices/infrastructure/repository/cached-devices.repository";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import { PrismaHistorySyncsRepository } from "@modules/devices/infrastructure/repository/prisma-history-syncs.repository";
import { HistorySyncTracker } from "@modules/devices/application/service/history-sync-tracker.service";
import type { IDeviceProfilesRepository } from "@modules/devices/domain/repository/device-profiles-repository.interface";
import { PrismaDeviceProfilesRepository } from "@modules/devices/infrastructure/repository/prisma-device-profiles.repository";

/** The WhatsApp gateway is bound by the composition root, which picks the
 *  implementation by `WHATSAPP_ENABLED`. The `DevicesRepository` token resolves
 *  to the cache decorator (it caches `findRef` only), which injects the Prisma
 *  repository by its class token. */
export function registerDevicesModule(container: DependencyContainer): void {
  container.registerSingleton(PrismaDevicesRepository);
  container.registerSingleton<IDevicesRepository>(
    DI_TOKENS.DevicesRepository,
    CachedDevicesRepository,
  );
  container.registerSingleton<IHistorySyncsRepository>(
    DI_TOKENS.HistorySyncsRepository,
    PrismaHistorySyncsRepository,
  );
  // One per process: the "sync now" imports that run in it.
  container.registerSingleton(DI_TOKENS.HistorySyncTracker, HistorySyncTracker);
  container.registerSingleton<IDeviceProfilesRepository>(
    DI_TOKENS.DeviceProfilesRepository,
    PrismaDeviceProfilesRepository,
  );
}
