import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Queues a dead webhook again, with all its attempts and the same `eventId`. */
@injectable()
export class ResendDeliveryUseCase {
  constructor(
    @inject(DI_TOKENS.WebhookDeliveriesRepository)
    private readonly deliveries: IWebhookDeliveriesRepository,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    deliveryId: string,
  ): Promise<void> {
    if (!(await this.deliveries.resend(accountId, deviceId, deliveryId))) {
      throw new NotFoundError(
        "Webhook delivery not found",
        undefined,
        ErrorCodes.WEBHOOK_DELIVERY_NOT_FOUND,
      );
    }
  }
}
