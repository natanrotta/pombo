import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeviceEventsListener } from "@modules/events/domain/provider/device-events-listener.interface";
import type { ILiveEventsListener } from "@modules/events/domain/provider/live-events-listener.interface";
import type { IDeviceEventsRepository } from "@modules/events/domain/repository/device-events-repository.interface";
import { PgDeviceEventsListener } from "@modules/events/infrastructure/provider/pg-device-events.listener";
import { PgLiveEventsListener } from "@modules/events/infrastructure/provider/pg-live-events.listener";
import { PrismaDeviceEventsRepository } from "@modules/events/infrastructure/repository/prisma-device-events.repository";

export function registerEventsModule(container: DependencyContainer): void {
  container.registerSingleton<IDeviceEventsRepository>(
    DI_TOKENS.DeviceEventsRepository,
    PrismaDeviceEventsRepository,
  );
  container.registerSingleton<IDeviceEventsListener>(
    DI_TOKENS.DeviceEventsListener,
    PgDeviceEventsListener,
  );
  container.registerSingleton<ILiveEventsListener>(
    DI_TOKENS.LiveEventsListener,
    PgLiveEventsListener,
  );
}
