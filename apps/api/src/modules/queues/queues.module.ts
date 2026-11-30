import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import { PrismaDeadLettersRepository } from "@modules/queues/infrastructure/repository/prisma-dead-letters.repository";

export function registerQueuesModule(container: DependencyContainer): void {
  container.registerSingleton<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
    PrismaDeadLettersRepository,
  );
}
