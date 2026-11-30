import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import { PrismaDevicesRepository } from "@modules/devices/infrastructure/repository/prisma-devices.repository";

/** The WhatsApp gateway is bound by the composition root, which picks the
 *  implementation by `WHATSAPP_ENABLED`. */
export function registerDevicesModule(container: DependencyContainer): void {
  container.registerSingleton<IDevicesRepository>(
    DI_TOKENS.DevicesRepository,
    PrismaDevicesRepository,
  );
}
