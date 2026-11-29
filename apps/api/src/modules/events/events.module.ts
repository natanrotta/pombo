import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeviceEventsRepository } from "@modules/events/domain/repository/device-events-repository.interface";
import { PrismaDeviceEventsRepository } from "@modules/events/infrastructure/repository/prisma-device-events.repository";

export function registerEventsModule(container: DependencyContainer): void {
  container.registerSingleton<IDeviceEventsRepository>(
    DI_TOKENS.DeviceEventsRepository,
    PrismaDeviceEventsRepository,
  );
}
