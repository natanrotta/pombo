import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { ReadReceiptTarget } from "@modules/conversations/domain/provider/channel.interface";
import { hasWindow } from "@modules/conversations/domain/value-object/service-window";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { IInstagramGraphApi } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/**
 * The "Visto" of what Pingo read, sent in the background after the read. Instagram takes it only
 * inside the 24 h window, and only for a person who wrote a direct message.
 * A refusal is final, and only a courtesy: it is logged, not tried again. No
 * answer at all raises, and the caller logs it.
 */
@injectable()
export class SendInstagramReadReceiptUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramAccountsRepository)
    private readonly accounts: IInstagramAccountsRepository,
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute({
    deviceId,
    igsid,
    windowClosesAt,
  }: ReadReceiptTarget): Promise<void> {
    if (!igsid || !hasWindow(windowClosesAt, new Date())) return;
    const credentials = await this.accounts.findCredentialsInternal(deviceId);
    if (!credentials) return; // deleted meanwhile
    try {
      await this.instagram.call(credentials, (access) =>
        this.graph.markSeen(access, igsid),
      );
    } catch (error) {
      if (!(error instanceof InstagramApiError) || error.canRetry) throw error;
      this.logger.warn(
        { deviceId, reason: error.reason },
        "Instagram did not take a read receipt",
      );
    }
  }
}
