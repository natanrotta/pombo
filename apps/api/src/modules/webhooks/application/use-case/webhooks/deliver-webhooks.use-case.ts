import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import {
  type Device,
  receiveSecretContext,
  waitingSecretContext,
} from "@modules/devices/domain/entity/device.entity";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { WebhookDelivery } from "@modules/webhooks/domain/entity/webhook-delivery.entity";
import type { IWebhookSender } from "@modules/webhooks/domain/provider/webhook-sender.interface";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

const BATCH_SIZE = 20;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
/** Added to the request timeout, for the DNS check and the database writes. */
const LEASE_MARGIN_MS = 30_000;

/**
 * Sends the deliveries that are due. At-least-once: a process that dies after
 * the POST and before saving the result sends it again, with the same
 * `eventId`.
 */
@injectable()
export class DeliverWebhooksUseCase {
  constructor(
    @inject(DI_TOKENS.WebhookDeliveriesRepository)
    private readonly deliveries: IWebhookDeliveriesRepository,
    @inject(DI_TOKENS.DevicesRepository)
    private readonly devicesRepository: IDevicesRepository,
    @inject(DI_TOKENS.WebhookSender)
    private readonly sender: IWebhookSender,
    @inject(DI_TOKENS.ContentCipher)
    private readonly cipher: IContentCipher,
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  /** Returns how many it handled: a full batch means there may be more. */
  async execute(): Promise<number> {
    const lease = this.config.WEBHOOK_TIMEOUT_MS + LEASE_MARGIN_MS;
    const due = await this.deliveries.claimDue(
      BATCH_SIZE,
      new Date(Date.now() + lease),
    );
    // One failure must not leave the others waiting for their lease to end.
    const results = await Promise.allSettled(
      due.map((delivery) => this.deliver(delivery)),
    );
    for (const result of results) {
      if (result.status === "fulfilled") continue;
      const { reason } = result as { reason: unknown };
      this.logger.error(
        { message: reason instanceof Error ? reason.message : String(reason) },
        "could not process a webhook delivery",
      );
    }
    return due.length;
  }

  private async deliver(delivery: WebhookDelivery): Promise<void> {
    // Read now: the URL or the secret may have changed since the event.
    const device = await this.devicesRepository.findByIdInternal(
      delivery.deviceId,
    );
    const url = device?.webhooks[delivery.hook];
    if (!device?.webhookSecret || !url) {
      await this.deliveries.markFailed(delivery.id, {
        statusCode: null,
        error: "no_url",
        retryAt: null,
      });
      return;
    }

    const sealed = sealedSecretOf(device, delivery.hook);
    const receiverSecret =
      sealed && this.cipher.open(sealed.context, sealed.secret);
    if (!delivery.event || (sealed && !receiverSecret)) {
      // Sealed with another key: trying again would not help.
      await this.deliveries.markFailed(delivery.id, {
        statusCode: null,
        error: "unreadable",
        retryAt: null,
      });
      return;
    }

    const result = await this.sender.send({
      url,
      secret: device.webhookSecret,
      receiverSecret,
      event: delivery.event,
    });
    if (result.ok) {
      await this.deliveries.markDelivered(delivery.id, result.statusCode);
      return;
    }
    const retryAt =
      result.retryable && delivery.attempts < this.config.WEBHOOK_MAX_ATTEMPTS
        ? new Date(Date.now() + this.retryDelay(delivery.attempts))
        : null;
    await this.deliveries.markFailed(delivery.id, {
      statusCode: result.statusCode,
      error: result.error,
      retryAt,
    });
    if (!retryAt) {
      this.logger.warn(
        {
          deviceId: delivery.deviceId,
          deliveryId: delivery.id,
          type: delivery.event.type,
          status: result.statusCode,
          error: result.error,
        },
        "webhook delivery gave up",
      );
    }
  }

  private retryDelay(attempts: number): number {
    const exponent = Math.min(attempts - 1, 20);
    return Math.min(
      this.config.WEBHOOK_RETRY_BASE_DELAY_MS * 2 ** exponent,
      MAX_RETRY_DELAY_MS,
    );
  }
}

/** The secret that the receiver of this hook gave, if any. */
function sealedSecretOf(
  device: Device,
  hook: WebhookDelivery["hook"],
): { context: string; secret: string } | null {
  const sealed = (context: string, secret: string | null) =>
    secret ? { context, secret } : null;
  switch (hook) {
    case "onReceive":
      return sealed(
        receiveSecretContext(device.id),
        device.sealedReceiveSecret,
      );
    case "onWaiting":
      return sealed(
        waitingSecretContext(device.id),
        device.sealedWaitingSecret,
      );
    default:
      return null;
  }
}
