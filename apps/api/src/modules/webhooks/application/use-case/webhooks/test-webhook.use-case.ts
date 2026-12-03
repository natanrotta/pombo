import { inject, injectable } from "tsyringe";
import { DEVICE_TYPE_WEBHOOKS } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type {
  TestWebhookDTO,
  TestWebhookResponseDTO,
} from "@modules/webhooks/application/dto/webhook-test.dto";
import { buildSampleWebhookEvent } from "@modules/webhooks/application/service/webhook-sample.builder";
import { sealedReceiverSecretOf } from "@modules/webhooks/application/use-case/webhooks/receiver-secret";
import type { IWebhookSender } from "@modules/webhooks/domain/provider/webhook-sender.interface";
import { BadRequestError, InternalError, NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/**
 * "Testar": POSTs a sample of the hook's event to its SAVED URL, once, signed
 * like a real one (the device's secret, and the receiver's when it gave one).
 * It goes through the same sender, so the same SSRF guard, timeout and
 * no-redirect rule apply. Nothing is queued or retried, and the receiver's body
 * is never read.
 */
@injectable()
export class TestWebhookUseCase {
  constructor(
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.WebhookSender)
    private readonly sender: IWebhookSender,
    @inject(DI_TOKENS.SecretCipher)
    private readonly cipher: IContentCipher,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    { hook }: TestWebhookDTO,
    userId: string,
  ): Promise<TestWebhookResponseDTO> {
    const device = await this.devicesRepository.findAny(accountId, deviceId);
    if (!device) {
      throw new NotFoundError(
        "Device not found",
        undefined,
        ErrorCodes.DEVICE_NOT_FOUND,
      );
    }
    if (!DEVICE_TYPE_WEBHOOKS[device.type].includes(hook)) {
      throw new BadRequestError(
        "Webhook not available for this type of device",
        undefined,
        ErrorCodes.WEBHOOK_NOT_AVAILABLE,
      );
    }
    const url = device.webhooks[hook];
    if (!url) {
      throw new BadRequestError(
        "Webhook has no saved URL",
        undefined,
        ErrorCodes.WEBHOOK_URL_MISSING,
      );
    }

    const sealed = sealedReceiverSecretOf(device, hook);
    const receiverSecret =
      sealed && this.cipher.open(sealed.context, sealed.secret);
    if (!device.webhookSecret || (sealed && !receiverSecret)) {
      // A real delivery would fail the same way ("unreadable").
      throw new InternalError(
        "Webhook secret unreadable",
        undefined,
        ErrorCodes.INTERNAL_ERROR,
      );
    }

    const startedAt = Date.now();
    const result = await this.sender.send({
      url,
      secret: device.webhookSecret,
      receiverSecret,
      event: buildSampleWebhookEvent(device, hook, new Date(startedAt)),
    });
    const response: TestWebhookResponseDTO = {
      delivered: result.ok,
      statusCode: result.statusCode,
      error: result.ok ? null : result.error,
      // Only a delivery says how long it took: the time of a failure would
      // tell how far an address the customer cannot see answers from.
      latencyMs: result.ok ? Date.now() - startedAt : null,
    };
    // Never the URL: it identifies the customer's infra, and can carry a token.
    this.logger.info(
      {
        accountId,
        userId,
        deviceId,
        hook,
        delivered: response.delivered,
        status: response.statusCode,
        error: response.error,
        latencyMs: response.latencyMs,
      },
      "webhook test sent",
    );
    return response;
  }
}
