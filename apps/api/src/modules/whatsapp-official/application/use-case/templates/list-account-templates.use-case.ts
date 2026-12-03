import { inject, injectable } from "tsyringe";
import {
  ACCOUNT_TEMPLATES_LIMIT,
  TEMPLATE_SENDS_DAYS,
  type AccountTemplatesDTO,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type {
  IOfficialAccountsRepository,
  OfficialAccountSummary,
} from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { summarizeSyncs } from "@modules/whatsapp-official/domain/value-object/template-sync-summary";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The templates of every official device of the account, or of the WABA of
 *  one, with their sends of the last days. Even when the official API is off:
 *  they were imported before. */
@injectable()
export class ListAccountTemplatesUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MessageTemplatesRepository)
    private readonly templates: IMessageTemplatesRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string | null,
    now = new Date(),
  ): Promise<AccountTemplatesDTO> {
    const wabas = await this.inView(accountId, deviceId);
    if (wabas.length === 0) {
      return { templates: [], truncated: false, sync: null };
    }

    const scope = deviceId === null ? null : wabas[0]!.officialAccountId;
    const since = new Date(now.getTime() - TEMPLATE_SENDS_DAYS * DAY_MS);
    // One more than shown says whether there are more.
    const [found, sends, syncs] = await Promise.all([
      this.templates.listByAccount(
        accountId,
        scope,
        ACCOUNT_TEMPLATES_LIMIT + 1,
      ),
      this.templates.countSends(accountId, since, deviceId),
      this.templates.lastSyncs(wabas.map((waba) => waba.officialAccountId)),
    ]);

    const truncated = found.length > ACCOUNT_TEMPLATES_LIMIT;
    const templates = found.slice(0, ACCOUNT_TEMPLATES_LIMIT);
    const byId = new Map(wabas.map((waba) => [waba.officialAccountId, waba]));
    return {
      templates: templates.flatMap((template) => {
        const waba = byId.get(template.officialAccountId);
        if (!waba) return [];
        return [
          {
            ...template.toJSON(),
            metaTemplateId: template.metaTemplateId,
            wabaId: waba.wabaId,
            deviceIds: waba.deviceIds,
            recentSends: sends.get(template.id) ?? 0,
          },
        ];
      }),
      truncated,
      sync: summarizeSyncs([...syncs.values()], wabas.length),
    };
  }

  private async inView(
    accountId: string,
    deviceId: string | null,
  ): Promise<OfficialAccountSummary[]> {
    const wabas = await this.accounts.listAccounts(accountId);
    if (deviceId === null) return wabas;
    const waba = wabas.find((one) => one.deviceIds.includes(deviceId));
    if (waba) return [waba];
    throw new NotFoundError(
      "Device not found",
      undefined,
      ErrorCodes.DEVICE_NOT_FOUND,
    );
  }
}
