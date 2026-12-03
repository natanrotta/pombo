import { randomBytes } from "node:crypto";
import { inject, injectable } from "tsyringe";
import type { RegisterDeviceResponseDTO } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { RegisterOfficialDeviceDTO } from "@modules/whatsapp-official/application/dto/official-device.dto";
import {
  MetaTokenService,
  type TokenCheckStep,
} from "@modules/whatsapp-official/application/service/meta-token.service";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import { BadRequestError, InternalError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/**
 * Creates an official device, only after Meta confirms all of it. It comes
 * before the subscription: a webhook about a number that does not exist yet
 * waits for it only for a while.
 */
@injectable()
export class RegisterOfficialDeviceUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialAccountsRepository)
    private readonly accounts: IOfficialAccountsRepository,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.MetaTokenService)
    private readonly tokens: MetaTokenService,
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    userId: string,
    { name, token, businessId: wabaId, phoneId }: RegisterOfficialDeviceDTO,
  ): Promise<RegisterDeviceResponseDTO> {
    this.official.assertEnabled();
    const tokenExpiresAt = await this.tokens.verify(token, wabaId);
    const phones = await this.check("phone_numbers", () =>
      this.meta.listPhoneNumbers(token, wabaId),
    );
    const phone = phones.find(({ id }) => id === phoneId);
    if (!phone) {
      throw new BadRequestError(
        "The number does not belong to this account",
        undefined,
        ErrorCodes.OFFICIAL_PHONE_NOT_FOUND,
      );
    }

    const webhookSecret = randomBytes(32).toString("hex");
    const id = await this.accounts.register({
      accountId,
      name,
      webhookSecret,
      wabaId,
      token,
      tokenExpiresAt,
      phone,
    });
    try {
      await this.check("subscribe", () => this.meta.subscribe(token, wabaId));
    } catch (error) {
      // It would never receive anything. Trying again is one click away.
      await this.accounts.delete(accountId, id).catch((reason: unknown) => {
        this.logger.error(
          {
            deviceId: id,
            error: reason instanceof Error ? reason.name : "unknown",
          },
          "could not undo the registration of an official device",
        );
        // Not Meta's error, which would say that there is no device.
        throw new InternalError("The device may have been created");
      });
      throw error;
    }
    this.logger.info(
      { accountId, userId, deviceId: id },
      "official device registered",
    );
    return { id, webhookSecret };
  }

  private async check<R>(
    during: TokenCheckStep,
    call: () => Promise<R>,
  ): Promise<R> {
    try {
      return await call();
    } catch (error) {
      throw this.tokens.translate(error, during);
    }
  }
}
