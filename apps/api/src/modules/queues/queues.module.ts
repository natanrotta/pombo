import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import type { IMaintenanceTasksRepository } from "@modules/queues/domain/repository/maintenance-tasks-repository.interface";
import { PrismaDeadLettersRepository } from "@modules/queues/infrastructure/repository/prisma-dead-letters.repository";
import { PrismaMaintenanceTasksRepository } from "@modules/queues/infrastructure/repository/prisma-maintenance-tasks.repository";

export function registerQueuesModule(container: DependencyContainer): void {
  container.registerSingleton<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
    PrismaDeadLettersRepository,
  );
  container.registerSingleton<IMaintenanceTasksRepository>(
    DI_TOKENS.MaintenanceTasksRepository,
    PrismaMaintenanceTasksRepository,
  );
}
