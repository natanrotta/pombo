import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import { PrismaConversationsRepository } from "@modules/conversations/infrastructure/repository/prisma-conversations.repository";

export function registerConversationsModule(
  container: DependencyContainer,
): void {
  container.registerSingleton<IConversationsRepository>(
    DI_TOKENS.ConversationsRepository,
    PrismaConversationsRepository,
  );
}
