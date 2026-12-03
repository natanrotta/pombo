import { inject, injectable } from "tsyringe";
import { type MetaErrorReason, metaErrorReason } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";

/** Asks Meta whether a number can send. */
@injectable()
export class CheckOfficialHealthUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
  ) {}

  /** Whether Meta answered: a refusal and a silence are both false. */
  async execute(deviceId: string): Promise<boolean> {
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials) return false; // deleted meanwhile
    try {
      const health = await this.official.call(credentials, (token) =>
        this.meta.getHealth(token, credentials.phoneNumberId),
      );
      await this.accounts.saveHealthInternal(deviceId, health, new Date());
      if (health.canSend === "BLOCKED") {
        await this.accounts.setStatusInternal(
          [deviceId],
          "BLOCKED",
          blockedReason(health.errorCode),
        );
      } else if (
        credentials.status === "BLOCKED" ||
        credentials.status === "CREDENTIALS_INVALID"
      ) {
        await this.accounts.recoverInternal(deviceId);
      }
      return true;
    } catch (error) {
      // What Meta said is already saved. Without an answer, the next check will
      // have one: neither is a job to run again.
      if (
        error instanceof MetaApiError ||
        error instanceof MetaUnreachableError
      ) {
        return false;
      }
      throw error;
    }
  }
}

/** The codes of the health check are its own, and most are not in the catalog. */
function blockedReason(code: number | null): MetaErrorReason {
  const reason = metaErrorReason(code);
  return reason === "unknown_error" ? "account_blocked" : reason;
}
