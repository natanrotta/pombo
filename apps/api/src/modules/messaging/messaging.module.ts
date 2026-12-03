import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import { PrismaOutboxRepository } from "@modules/messaging/infrastructure/repository/prisma-outbox.repository";
import { WhatsAppChannel } from "@modules/messaging/application/service/whatsapp-channel.service";
import { WhatsAppDeviceProfileSource } from "@modules/messaging/application/service/whatsapp-device-profile.service";

export function registerMessagingModule(container: DependencyContainer): void {
  container.registerSingleton<IOutboxRepository>(
    DI_TOKENS.OutboxRepository,
    PrismaOutboxRepository,
  );
  container.register(DI_TOKENS.Channel, { useClass: WhatsAppChannel });
  container.register(DI_TOKENS.DeviceProfileSource, {
    useClass: WhatsAppDeviceProfileSource,
  });
}
