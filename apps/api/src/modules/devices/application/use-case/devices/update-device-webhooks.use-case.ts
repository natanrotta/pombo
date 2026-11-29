import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { DeviceResponseDTO } from "@pingo/shared-types";
import { UpdateDeviceWebhooksDTO } from "@modules/devices/application/dto/device.dto";
import {
  receiveSecretContext,
  waitingSecretContext,
} from "@modules/devices/domain/entity/device.entity";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/**
 * Configures a device's per-event webhook URLs. Partial update: only the keys
 * present in the payload are written (`null` clears a URL, an absent key leaves
 * it unchanged). The `webhookSecret` is never touched or re-exposed, and the
 * receivers' secrets are sealed before they are stored. Scoped by
 * account (R1) — the repository raises DEVICE_NOT_FOUND for a cross-account id.
 */
@injectable()
export class UpdateDeviceWebhooksUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.ContentCipher)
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
