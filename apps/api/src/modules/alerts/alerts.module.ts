import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IAlertsRepository } from "@modules/alerts/domain/repository/alerts-repository.interface";
import { PrismaAlertsRepository } from "@modules/alerts/infrastructure/repository/prisma-alerts.repository";

export function registerAlertsModule(container: DependencyContainer): void {
  container.registerSingleton<IAlertsRepository>(
    DI_TOKENS.AlertsRepository,
    PrismaAlertsRepository,
  );
}
