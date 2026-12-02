import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { env } from "@core/config";
import { logger } from "@core/http/logger";
import { describeError } from "@core/provider/queue/job-error";
import { runAlerts } from "@modules/alerts/infrastructure/job/alerts.job";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IDeviceEventsRepository } from "@modules/events/domain/repository/device-events-repository.interface";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import { runQueueMaintenance } from "@modules/queues/infrastructure/job/queues.job";
import type { IRepliesRepository } from "@modules/replies/domain/repository/replies-repository.interface";
import { runReplies } from "@modules/replies/infrastructure/job/replies.job";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type { IOfficialOutboxRepository } from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import type { IInstagramOutboxRepository } from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import { startRepeating } from "./start-repeating";

const DAY_MS = 24 * 60 * 60 * 1000;
const ALERTS_INTERVAL_MS = 30_000;
const REPLIES_INTERVAL_MS = 30_000;
const QUEUES_INTERVAL_MS = 15_000;
const RETENTION_INTERVAL_MS = 60 * 60 * 1000;
/** Long enough to look back on a month of connection history. */
const CONNECTION_LOG_DAYS = 90;
const DEAD_LETTER_DAYS = 30;
/** Meta sends a webhook again for up to 7 days, and only its row tells that it
 *  was already processed: its message may be gone. */
const OFFICIAL_WEBHOOK_DAYS = 8;
/** Meta sends an Instagram webhook again for 36 hours. */
const INSTAGRAM_WEBHOOK_DAYS = 2;
/** As long as Meta keeps an uploaded file. */
const OFFICIAL_MEDIA_DAYS = 30;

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
    officialOutbox: () =>
      container
        .resolve<IOfficialOutboxRepository>(DI_TOKENS.OfficialOutboxRepository)
        .purge(cutoff),
    // A failed one can be redriven for as long as its dead letter is kept.
    officialWebhooks: () =>
      container
        .resolve<IOfficialInboxRepository>(DI_TOKENS.OfficialInboxRepository)
        .purgeEvents(
          daysAgo(Math.max(env.MESSAGE_RETENTION_DAYS, OFFICIAL_WEBHOOK_DAYS)),
          daysAgo(DEAD_LETTER_DAYS),
        ),
    instagramOutbox: () =>
      container
        .resolve<IInstagramOutboxRepository>(
          DI_TOKENS.InstagramOutboxRepository,
        )
        .purge(cutoff),
    instagramWebhooks: () =>
      container
        .resolve<IInstagramInboxRepository>(DI_TOKENS.InstagramInboxRepository)
        .purgeEvents(
          daysAgo(Math.max(env.MESSAGE_RETENTION_DAYS, INSTAGRAM_WEBHOOK_DAYS)),
          daysAgo(DEAD_LETTER_DAYS),
        ),
    // Comments and mentions are kept as long as the messages.
    instagramInteractions: () =>
      container
        .resolve<IInstagramInteractionsRepository>(
          DI_TOKENS.InstagramInteractionsRepository,
        )
        .purge(cutoff),
    officialMedia: () =>
      container
        .resolve<IOfficialOutboxRepository>(DI_TOKENS.OfficialOutboxRepository)
        .purgeMedia(daysAgo(OFFICIAL_MEDIA_DAYS)),
    templateSyncs: () =>
      container
        .resolve<IMessageTemplatesRepository>(
          DI_TOKENS.MessageTemplatesRepository,
        )
        .purgeSyncs(daysAgo(DEAD_LETTER_DAYS)),
    deadLetters: () =>
      container
        .resolve<IDeadLettersRepository>(DI_TOKENS.DeadLettersRepository)
        .purge(daysAgo(DEAD_LETTER_DAYS)),
  };
  for (const [table, purge] of Object.entries(steps)) {
    try {
      const deleted = await purge();
      if (deleted > 0) logger.info({ table, deleted }, "expired data deleted");
    } catch (error) {
      logger.error(
        {
          table,
          error: describeError(error).kind,
        },
        "could not delete expired data",
      );
    }
  }
}

/**
 * Starts the background work of this process and returns how to stop it, which
 * waits for what is running. The state is all in Postgres, so it is safe with
 * several processes, and a restart continues where it stopped.
 */
export function startBackgroundJobs(
  role: typeof env.PROCESS_ROLE,
): () => Promise<void> {
  // Every role looks for problems: without a worker, only another process can
  // tell that there is none.
  const jobs = [
    startRepeating("alerts", ALERTS_INTERVAL_MS, runAlerts, logger),
  ];
  if (role !== "web") {
    jobs.push(
      startRepeating("replies", REPLIES_INTERVAL_MS, runReplies, logger),
      startRepeating("queues", QUEUES_INTERVAL_MS, runQueueMaintenance, logger),
      startRepeating("retention", RETENTION_INTERVAL_MS, purgeExpired, logger),
    );
  }
  return async () => {
    await Promise.all(jobs.map((stop) => stop()));
  };
}
