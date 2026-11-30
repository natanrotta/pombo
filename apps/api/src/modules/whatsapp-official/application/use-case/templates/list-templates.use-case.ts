import { inject, injectable } from "tsyringe";
import type { MessageTemplatesDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";

@injectable()
export class ListTemplatesUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.MessageTemplatesRepository)
    private readonly templates: IMessageTemplatesRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
  ): Promise<MessageTemplatesDTO> {
    const { officialAccountId } = await this.official.credentials(
      accountId,
      deviceId,
    );
    const [templates, sync] = await Promise.all([
      this.templates.list(officialAccountId),
      this.templates.lastSync(officialAccountId),
    ]);
    return { templates: templates.map((template) => template.toJSON()), sync };
  }
}
