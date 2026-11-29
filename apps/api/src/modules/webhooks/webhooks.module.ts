import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IWebhookSender } from "@modules/webhooks/domain/provider/webhook-sender.interface";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import { HttpWebhookSender } from "@modules/webhooks/infrastructure/provider/http-webhook-sender";
import { PrismaWebhookDeliveriesRepository } from "@modules/webhooks/infrastructure/repository/prisma-webhook-deliveries.repository";

export function registerWebhooksModule(container: DependencyContainer): void {
  container.registerSingleton<IWebhookSender>(
    DI_TOKENS.WebhookSender,
    HttpWebhookSender,
  );
  container.registerSingleton<IWebhookDeliveriesRepository>(
    DI_TOKENS.WebhookDeliveriesRepository,
    PrismaWebhookDeliveriesRepository,
  );
}
