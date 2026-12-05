import { container } from "tsyringe";
import { env } from "@core/config";
import { DI_TOKENS } from "@core/container/tokens";
import { logger } from "@core/http/logger";
import { runAlerts } from "@modules/alerts/infrastructure/job/alerts.job";
import {
  MEDIA_STORE_INTERVAL_MS,
  runMediaStore,
} from "@modules/conversations/infrastructure/job/media.job";
import type { HistorySyncTracker } from "@modules/devices/application/service/history-sync-tracker.service";
import {
  DEVICE_PROFILE_INTERVAL_MS,
  runDeviceProfiles,
} from "@modules/devices/infrastructure/job/device-profile.job";
import { runReplies } from "@modules/replies/infrastructure/job/replies.job";
import { startWebhookLoop } from "@modules/webhooks/infrastructure/job/webhook.job";
import {
  OFFICIAL_HEALTH_INTERVAL_MS,
  runOfficialHealthChecks,
} from "@modules/whatsapp-official/infrastructure/job/official.job";
import { ErrorCodes } from "@shared/error/error-codes";
import { startDaily } from "./daily";
import {
  INTERRUPTED_SENDS_INTERVAL_MS,
  runInterruptedSends,
} from "./interrupted-sends";
import { startRepeating } from "./start-repeating";

const ALERTS_INTERVAL_MS = 30_000;
const REPLIES_INTERVAL_MS = 30_000;

/**
 * Starts the background work of this process and returns how to stop it, which
 * waits for what is running. Every loop reads its work from Postgres and
 * claims it there (SKIP LOCKED, a lease, or an advisory lock for the daily
 * tasks), so it is safe with several processes, and a restart continues where
 * it stopped. Nothing lives in Redis.
 */
export function startBackgroundJobs(): () => Promise<void> {
  const jobs = [
    startRepeating("alerts", ALERTS_INTERVAL_MS, runAlerts, logger),
    // Whichever process starts first settles what one that died left open.
    startRepeating(
      "interrupted-sends",
      INTERRUPTED_SENDS_INTERVAL_MS,
      runInterruptedSends,
      logger,
    ),
    startRepeating("replies", REPLIES_INTERVAL_MS, runReplies, logger),
    // The files of the messages: copied to the storage, and deleted with
    // their messages; and the photos of the contacts.
    startRepeating(
      "media-store",
      MEDIA_STORE_INTERVAL_MS,
      runMediaStore,
      logger,
    ),
    startRepeating(
      "device-profiles",
      DEVICE_PROFILE_INTERVAL_MS,
      runDeviceProfiles,
      logger,
    ),
    startWebhookLoop(logger),
    startDaily(logger),
  ];
  if (env.WHATSAPP_OFFICIAL_ENABLED) {
    jobs.push(
      startRepeating(
        "official-health",
        OFFICIAL_HEALTH_INTERVAL_MS,
        runOfficialHealthChecks,
        logger,
      ),
    );
  }
  return async () => {
    // A "sync now" takes minutes: it stops before its next chat.
    container
      .resolve<HistorySyncTracker>(DI_TOKENS.HistorySyncTracker)
      .stopAll(ErrorCodes.HISTORY_SYNC_UNAVAILABLE, new Date());
    await Promise.all(jobs.map((stop) => stop()));
  };
}
