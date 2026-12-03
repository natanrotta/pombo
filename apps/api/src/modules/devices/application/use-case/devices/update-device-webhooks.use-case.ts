import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import {
  DEVICE_TYPE_WEBHOOKS,
  DEVICE_WEBHOOK_HOOKS,
  type DeviceResponseDTO,
} from "@pingo/shared-types";
import { UpdateDeviceWebhooksDTO } from "@modules/devices/application/dto/device.dto";
import {
  receiveSecretContext,
  waitingSecretContext,
} from "@modules/devices/domain/entity/device.entity";
import { BadRequestError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/**
 * Configures a device's per-event webhook URLs. Partial update: only the keys
 * present in the payload are written (`null` clears a URL, an absent key leaves
 * it unchanged). A URL for a hook its type never calls is refused. The
 * `webhookSecret` is never touched or re-exposed, and the receivers' secrets
 * are sealed before they are stored. Scoped by account (R1).
 */
@injectable()
export class UpdateDeviceWebhooksUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.SecretCipher)
    private readonly cipher: IContentCipher,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    id: string,
    input: UpdateDeviceWebhooksDTO,
    userId: string,
  ): Promise<DeviceResponseDTO> {
    const current = await this.devicesRepository.findAny(accountId, id);
    if (!current) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    // Clearing one is always allowed: it leaves nothing behind.
    const foreign = DEVICE_WEBHOOK_HOOKS.filter(
      (hook) =>
        input[hook] && !DEVICE_TYPE_WEBHOOKS[current.type].includes(hook),
    );
    if (foreign.length > 0) {
      throw new BadRequestError(
        "Webhook not available for this type of device",
        { hooks: foreign },
        ErrorCodes.WEBHOOK_NOT_AVAILABLE,
      );
    }

    const { onReceiveSecret, onWaitingSecret, ...settings } = input;
    const device = await this.devicesRepository.updateWebhooks(accountId, id, {
      ...settings,
      ...(onReceiveSecret !== undefined && {
        sealedReceiveSecret:
          onReceiveSecret &&
          this.cipher.seal(receiveSecretContext(id), onReceiveSecret),
      }),
      ...(onWaitingSecret !== undefined && {
        sealedWaitingSecret:
          onWaitingSecret &&
          this.cipher.seal(waitingSecretContext(id), onWaitingSecret),
      }),
    });
    // Only the names: a URL can carry a secret.
    this.logger.info(
      {
        accountId,
        userId,
        deviceId: id,
        changed: Object.keys(input),
      },
      "device webhooks changed",
    );
    return device.toJSON();
  }
}
