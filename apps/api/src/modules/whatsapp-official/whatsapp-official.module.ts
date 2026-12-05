import type { DependencyContainer } from "tsyringe";
import { OfficialChannel } from "@modules/whatsapp-official/application/service/official-channel.service";
import { DI_TOKENS } from "@core/container/tokens";
import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { OfficialDeviceProfileSource } from "@modules/whatsapp-official/application/service/official-device-profile.service";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import { TemplateImportService } from "@modules/whatsapp-official/application/service/template-import.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type { IOfficialSendsRepository } from "@modules/whatsapp-official/domain/repository/official-sends-repository.interface";
import { GraphMetaCloudApi } from "@modules/whatsapp-official/infrastructure/provider/graph-meta-cloud-api";
import { PrismaMessageTemplatesRepository } from "@modules/whatsapp-official/infrastructure/repository/prisma-message-templates.repository";
import { PrismaOfficialAccountsRepository } from "@modules/whatsapp-official/infrastructure/repository/prisma-official-accounts.repository";
import { PrismaOfficialInboxRepository } from "@modules/whatsapp-official/infrastructure/repository/prisma-official-inbox.repository";
import { PrismaOfficialSendsRepository } from "@modules/whatsapp-official/infrastructure/repository/prisma-official-sends.repository";

export function registerWhatsAppOfficialModule(
  container: DependencyContainer,
): void {
  container.registerSingleton<IMetaCloudApi>(
    DI_TOKENS.MetaCloudApi,
    GraphMetaCloudApi,
  );
  container.registerSingleton<IOfficialAccountsRepository>(
    DI_TOKENS.OfficialAccountsRepository,
    PrismaOfficialAccountsRepository,
  );
  container.registerSingleton<IOfficialInboxRepository>(
    DI_TOKENS.OfficialInboxRepository,
    PrismaOfficialInboxRepository,
  );
  container.registerSingleton<IOfficialSendsRepository>(
    DI_TOKENS.OfficialSendsRepository,
    PrismaOfficialSendsRepository,
  );
  container.registerSingleton<IMessageTemplatesRepository>(
    DI_TOKENS.MessageTemplatesRepository,
    PrismaMessageTemplatesRepository,
  );
  container.register(DI_TOKENS.OfficialMetaService, {
    useClass: OfficialMetaService,
  });
  container.register(DI_TOKENS.MetaTokenService, {
    useClass: MetaTokenService,
  });
  // One per process: it knows which imports run here.
  container.registerSingleton(
    DI_TOKENS.TemplateImportService,
    TemplateImportService,
  );
  container.register(DI_TOKENS.Channel, { useClass: OfficialChannel });
  container.register(DI_TOKENS.DeviceProfileSource, {
    useClass: OfficialDeviceProfileSource,
  });
}
