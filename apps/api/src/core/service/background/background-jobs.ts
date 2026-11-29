import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { env } from "@core/config";
import { logger } from "@core/http/logger";
import { runAlerts } from "@modules/alerts/infrastructure/job/alerts.job";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IDeviceEventsRepository } from "@modules/events/domain/repository/device-events-repository.interface";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import type { IRepliesRepository } from "@modules/replies/domain/repository/replies-repository.interface";
import { runReplies } from "@modules/replies/infrastructure/job/replies.job";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import { runWebhooks } from "@modules/webhooks/infrastructure/job/webhook.job";
import { startRepeating } from "./start-repeating";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEBHOOK_INTERVAL_MS = 1000;
const ALERTS_INTERVAL_MS = 30_000;
const REPLIES_INTERVAL_MS = 30_000;
const RETENTION_INTERVAL_MS = 60 * 60 * 1000;
/** Long enough to look back on a month of connection history. */
const CONNECTION_LOG_DAYS = 90;

const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);

/** Deletes everything past its retention, in every account. One table that
 *  fails does not stop the others. */
export async function purgeExpired(): Promise<void> {
  const cutoff = daysAgo(env.MESSAGE_RETENTION_DAYS);
  const steps: Record<string, () => Promise<number>> = {
    messages: () =>
      container
        .resolve<IConversationsRepository>(DI_TOKENS.ConversationsRepository)
        .purgeMessages(cutoff),
    outbox: () =>
      container
        .resolve<IOutboxRepository>(DI_TOKENS.OutboxRepository)
        .purge(cutoff),
    events: () =>
      container
        .resolve<IDeviceEventsRepository>(DI_TOKENS.DeviceEventsRepository)
        .purge(cutoff),
    deliveries: () =>
      container
        .resolve<IWebhookDeliveriesRepository>(
          DI_TOKENS.WebhookDeliveriesRepository,
        )
        .purge(cutoff),
    // After the messages: a notice that outlived its message means nothing.
    replyNotices: () =>
      container
        .resolve<IRepliesRepository>(DI_TOKENS.RepliesRepository)
        .purge(cutoff),
    connectionLog: () =>
      container
        .resolve<IDevicesRepository>(DI_TOKENS.DevicesRepository)
        .purgeConnectionLog(daysAgo(CONNECTION_LOG_DAYS)),
  };
  for (const [table, purge] of Object.entries(steps)) {
    try {
      const deleted = await purge();
      if (deleted > 0) logger.info({ table, deleted }, "expired data deleted");
    } catch (error) {
      logger.error(
        {
          table,
          message: error instanceof Error ? error.message : String(error),
        },
        "could not delete expired data",
      );
    }
  }
}

/**
 * Starts the API's background work and returns how to stop it, which waits for
 * what is running. The state is all in Postgres, so it is safe with several API
 * processes, and a restart continues where it stopped.
 */
export function startBackgroundJobs(): () => Promise<void> {
  const jobs = [
    startRepeating("webhooks", WEBHOOK_INTERVAL_MS, runWebhooks, logger),
    startRepeating("alerts", ALERTS_INTERVAL_MS, runAlerts, logger),
    startRepeating("replies", REPLIES_INTERVAL_MS, runReplies, logger),
    startRepeating("retention", RETENTION_INTERVAL_MS, purgeExpired, logger),
  ];
  return async () => {
    await Promise.all(jobs.map((stop) => stop()));
  };
}
