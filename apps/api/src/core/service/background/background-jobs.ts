import { env } from "@core/config";
import { logger } from "@core/http/logger";
import {
  API_USAGE_FLUSH_INTERVAL_MS,
  flushApiUsage,
} from "@modules/account/infrastructure/job/api-usage.job";
import { runAlerts } from "@modules/alerts/infrastructure/job/alerts.job";
import {
  MEDIA_STORE_INTERVAL_MS,
  runMediaStore,
} from "@modules/conversations/infrastructure/job/media.job";
import { runQueueMaintenance } from "@modules/queues/infrastructure/job/queues.job";
import { runReplies } from "@modules/replies/infrastructure/job/replies.job";
import {
  runTemplateAutoSync,
  TEMPLATE_AUTO_SYNC_INTERVAL_MS,
} from "@modules/whatsapp-official/infrastructure/job/template-auto-sync.job";
import {
  INTERRUPTED_SENDS_INTERVAL_MS,
  runInterruptedSends,
} from "./interrupted-sends";
import { startRepeating } from "./start-repeating";

const ALERTS_INTERVAL_MS = 30_000;
const REPLIES_INTERVAL_MS = 30_000;
const QUEUES_INTERVAL_MS = 15_000;

/**
 * Starts the background work of this process and returns how to stop it, which
 * waits for what is running. The state is all in Postgres, so it is safe with
 * several processes, and a restart continues where it stopped. The nightly
 * cleanup is a queue (`maintenance.ts`), which the queue sweep feeds.
 */
export function startBackgroundJobs(
  role: typeof env.PROCESS_ROLE,
): () => Promise<void> {
  // Every role looks for problems: without a worker, only another process can
  // tell that there is none.
  const jobs = [
    startRepeating("alerts", ALERTS_INTERVAL_MS, runAlerts, logger),
    // Every role: whichever process starts first settles what one that died
    // left open.
    startRepeating(
      "interrupted-sends",
      INTERRUPTED_SENDS_INTERVAL_MS,
      runInterruptedSends,
      logger,
    ),
  ];
  // Where the API is served, its requests are counted in memory.
  const servesApi = role !== "worker";
  if (servesApi) {
    jobs.push(
      startRepeating(
        "api-usage",
        API_USAGE_FLUSH_INTERVAL_MS,
        flushApiUsage,
        logger,
      ),
    );
  }
  if (role !== "web") {
    jobs.push(
      startRepeating("replies", REPLIES_INTERVAL_MS, runReplies, logger),
      // The files of the messages: copied to the storage, and deleted with
      // their messages.
      startRepeating(
        "media-store",
        MEDIA_STORE_INTERVAL_MS,
        runMediaStore,
        logger,
      ),
      startRepeating("queues", QUEUES_INTERVAL_MS, runQueueMaintenance, logger),
      startRepeating(
        "template-auto-sync",
        TEMPLATE_AUTO_SYNC_INTERVAL_MS,
        runTemplateAutoSync,
        logger,
      ),
    );
  }
  return async () => {
    await Promise.all(jobs.map((stop) => stop()));
    // The server no longer takes requests: the last counts are written now.
    if (servesApi) {
      await flushApiUsage().catch((error: unknown) => {
        logger.error(
          {
            job: "api-usage",
            message: error instanceof Error ? error.message : String(error),
          },
          "background job failed",
        );
      });
    }
  };
}
