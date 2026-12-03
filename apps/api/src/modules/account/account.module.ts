import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { ApiUsageRecorder } from "@modules/account/application/service/api-usage-recorder";
import { IApiTokenRepository } from "@modules/account/domain/repository/api-token-repository.interface";
import type { IApiUsageRepository } from "@modules/account/domain/repository/api-usage-repository.interface";
import { PrismaApiTokenRepository } from "@modules/account/infrastructure/repository/prisma-api-token.repository";
import { PrismaApiUsageRepository } from "@modules/account/infrastructure/repository/prisma-api-usage.repository";

/**
 * DI wiring for the account domain (tenancy + public-API credential).
 * Registers the api-token and api-usage repositories and the one recorder of
 * the process (it holds the counts until a flush); the use cases are
 * `@injectable()` and resolved on demand.
 */
export function registerAccountModule(container: DependencyContainer): void {
  container.registerSingleton<IApiTokenRepository>(
    DI_TOKENS.ApiTokenRepository,
    PrismaApiTokenRepository,
  );
  container.registerSingleton<IApiUsageRepository>(
    DI_TOKENS.ApiUsageRepository,
    PrismaApiUsageRepository,
  );
  container.registerSingleton(DI_TOKENS.ApiUsageRecorder, ApiUsageRecorder);
}
