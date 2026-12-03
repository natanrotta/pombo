import type { DependencyContainer } from "tsyringe";
import { InstagramChannel } from "@modules/instagram/application/service/instagram-channel.service";
import { DI_TOKENS } from "@core/container/tokens";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import { InstagramDeviceProfileSource } from "@modules/instagram/application/service/instagram-device-profile.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import type { IInstagramOutboxRepository } from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import { GraphInstagramApi } from "@modules/instagram/infrastructure/provider/graph-instagram-api";
import { PrismaInstagramAccountsRepository } from "@modules/instagram/infrastructure/repository/prisma-instagram-accounts.repository";
import { PrismaInstagramInboxRepository } from "@modules/instagram/infrastructure/repository/prisma-instagram-inbox.repository";
import { PrismaInstagramInteractionsRepository } from "@modules/instagram/infrastructure/repository/prisma-instagram-interactions.repository";
import { PrismaInstagramOutboxRepository } from "@modules/instagram/infrastructure/repository/prisma-instagram-outbox.repository";
import { POST_PICTURES } from "@modules/instagram/application/use-case/messages/preview-instagram-post.use-case";
import { MemoCache } from "@shared/util/memo-cache";

export function registerInstagramModule(container: DependencyContainer): void {
  container.registerSingleton<IInstagramGraphApi>(
    DI_TOKENS.InstagramGraphApi,
    GraphInstagramApi,
  );
  container.registerSingleton<IInstagramAccountsRepository>(
    DI_TOKENS.InstagramAccountsRepository,
    PrismaInstagramAccountsRepository,
  );
  container.registerSingleton<IInstagramInboxRepository>(
    DI_TOKENS.InstagramInboxRepository,
    PrismaInstagramInboxRepository,
  );
  container.registerSingleton<IInstagramOutboxRepository>(
    DI_TOKENS.InstagramOutboxRepository,
    PrismaInstagramOutboxRepository,
  );
  container.registerSingleton<IInstagramInteractionsRepository>(
    DI_TOKENS.InstagramInteractionsRepository,
    PrismaInstagramInteractionsRepository,
  );
  container.register(DI_TOKENS.InstagramApiService, {
    useClass: InstagramApiService,
  });
  container.registerInstance(
    DI_TOKENS.InstagramPostPictures,
    new MemoCache<string | null>(POST_PICTURES),
  );
  container.register(DI_TOKENS.Channel, { useClass: InstagramChannel });
  container.register(DI_TOKENS.DeviceProfileSource, {
    useClass: InstagramDeviceProfileSource,
  });
}
