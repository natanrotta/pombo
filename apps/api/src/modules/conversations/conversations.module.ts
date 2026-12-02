import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IMediaUploadsRepository } from "@modules/conversations/domain/repository/media-uploads-repository.interface";
import type { IMessageMediaRepository } from "@modules/conversations/domain/repository/message-media-repository.interface";
import { PrismaConversationsRepository } from "@modules/conversations/infrastructure/repository/prisma-conversations.repository";
import { PrismaMediaUploadsRepository } from "@modules/conversations/infrastructure/repository/prisma-media-uploads.repository";
import { PrismaMessageMediaRepository } from "@modules/conversations/infrastructure/repository/prisma-message-media.repository";

export function registerConversationsModule(
  container: DependencyContainer,
): void {
  container.registerSingleton<IConversationsRepository>(
    DI_TOKENS.ConversationsRepository,
    PrismaConversationsRepository,
  );
  container.registerSingleton<IMessageMediaRepository>(
    DI_TOKENS.MessageMediaRepository,
    PrismaMessageMediaRepository,
  );
  container.registerSingleton<IMediaUploadsRepository>(
    DI_TOKENS.MediaUploadsRepository,
    PrismaMediaUploadsRepository,
  );
}
