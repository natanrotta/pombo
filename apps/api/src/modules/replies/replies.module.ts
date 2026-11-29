import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IRepliesRepository } from "@modules/replies/domain/repository/replies-repository.interface";
import { PrismaRepliesRepository } from "@modules/replies/infrastructure/repository/prisma-replies.repository";

export function registerRepliesModule(container: DependencyContainer): void {
  container.registerSingleton<IRepliesRepository>(
    DI_TOKENS.RepliesRepository,
    PrismaRepliesRepository,
  );
}
