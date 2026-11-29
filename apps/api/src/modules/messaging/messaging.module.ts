import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import { PrismaOutboxRepository } from "@modules/messaging/infrastructure/repository/prisma-outbox.repository";

export function registerMessagingModule(container: DependencyContainer): void {
  container.registerSingleton<IOutboxRepository>(
    DI_TOKENS.OutboxRepository,
    PrismaOutboxRepository,
  );
}
