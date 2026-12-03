import { z } from "zod";
import { container, type InjectionToken } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { logger } from "@core/http/logger";
import type { IApiUsageRepository } from "@modules/account/domain/repository/api-usage-repository.interface";
import type { IEmailVerificationPinRepository } from "@modules/auth/domain/repository/email-verification-pin-repository.interface";
import type { IPasswordResetTokenRepository } from "@modules/auth/domain/repository/password-reset-token-repository.interface";
import { PurgeStoredFilesUseCase } from "@modules/conversations/application/use-case/media";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDevicesRepository } from "@modules/devices/domain/repository/devices-repository.interface";
import type { IDeviceEventsRepository } from "@modules/events/domain/repository/device-events-repository.interface";
import { RenewInstagramTokensUseCase } from "@modules/instagram/application/use-case/devices";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import type { IInstagramOutboxRepository } from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import type { IOutboxRepository } from "@modules/messaging/domain/repository/outbox-repository.interface";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import type { IMediaUploadsRepository } from "@modules/conversations/domain/repository/media-uploads-repository.interface";
import { uploadsExpiredBefore } from "@modules/conversations/domain/value-object/media-upload";
import type { IMaintenanceTasksRepository } from "@modules/queues/domain/repository/maintenance-tasks-repository.interface";
import type { IRepliesRepository } from "@modules/replies/domain/repository/replies-repository.interface";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import { RenewOfficialTokensUseCase } from "@modules/whatsapp-official/application/use-case/devices";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type { IOfficialOutboxRepository } from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import type {
  IQueueProvider,
  QueueDefinition,
  WorkSource,
} from "@shared/provider/queue-provider.interface";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The tasks run once a day, from this hour on, in São Paulo. */
export const MAINTENANCE_HOUR = 3;
const DAY_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The day (`YYYY-MM-DD`) whose run is due: today from 03:00 in São Paulo,
 *  yesterday before that. */
export const maintenanceDay = (now: Date): string =>
  DAY_FORMAT.format(new Date(now.getTime() - MAINTENANCE_HOUR * HOUR_MS));

/**
 * How long each kind of row is kept. Messages, their reactions, chats,
 * contacts and Instagram comments are kept for good: nothing here deletes them.
 */
export const RETENTION_DAYS = {
  /** Work that is over: events, deliveries, sends. */
  done: 7,
  /** Meta sends a webhook again for up to 7 days, and only its row tells that
   *  it was already processed. */
  officialWebhooks: 8,
  /** Meta sends an Instagram webhook again for 36 hours. */
  instagramWebhooks: 2,
  /** Long enough to redrive a failure, and to look back on a month. */
  failed: 30,
  /** As long as Meta keeps an uploaded file. */
  officialMedia: 30,
  /** A chat still waiting after this stops being announced. */
  replyNotices: 30,
  /** A month of connection history, looked back on. */
  connectionLog: 90,
  /** A code or a link past its expiry is useless; a day keeps the trail. */
  expiredCredentials: 1,
  /** The provider's payload of a message whose file is settled (P15). */
  rawPayloads: 30,
  /** The API screen shows the last 24 hours; a day more covers the edge. */
  apiRequests: 2,
} as const;

type Resolve = <T>(token: InjectionToken<T>) => T;

/** Each task deletes one kind of row, in every account, and says how many. The
 *  last two delete nothing: they renew the tokens of Meta that are about to
 *  expire, and say how many they renewed. */
export function maintenanceTasks(
  resolve: Resolve,
  now: Date,
): Record<string, () => Promise<number>> {
  const daysAgo = (days: number): Date =>
    new Date(now.getTime() - days * DAY_MS);
  const done = daysAgo(RETENTION_DAYS.done);
  const failed = daysAgo(RETENTION_DAYS.failed);
  return {
    events: () =>
      resolve<IDeviceEventsRepository>(DI_TOKENS.DeviceEventsRepository).purge(
        done,
      ),
    deliveries: () =>
      resolve<IWebhookDeliveriesRepository>(
        DI_TOKENS.WebhookDeliveriesRepository,
      ).purge(done),
    outbox: () =>
      resolve<IOutboxRepository>(DI_TOKENS.OutboxRepository).purge(done),
    officialOutbox: () =>
      resolve<IOfficialOutboxRepository>(
        DI_TOKENS.OfficialOutboxRepository,
      ).purge(done),
    instagramOutbox: () =>
      resolve<IInstagramOutboxRepository>(
        DI_TOKENS.InstagramOutboxRepository,
      ).purge(done),
    replyNotices: () =>
      resolve<IRepliesRepository>(DI_TOKENS.RepliesRepository).purge(
        daysAgo(RETENTION_DAYS.replyNotices),
      ),
    connectionLog: () =>
      resolve<IDevicesRepository>(
        DI_TOKENS.DevicesRepository,
      ).purgeConnectionLog(daysAgo(RETENTION_DAYS.connectionLog)),
    // A failed one can be redriven for as long as its dead letter is kept.
    officialWebhooks: () =>
      resolve<IOfficialInboxRepository>(
        DI_TOKENS.OfficialInboxRepository,
      ).purgeEvents(daysAgo(RETENTION_DAYS.officialWebhooks), failed),
    instagramWebhooks: () =>
      resolve<IInstagramInboxRepository>(
        DI_TOKENS.InstagramInboxRepository,
      ).purgeEvents(daysAgo(RETENTION_DAYS.instagramWebhooks), failed),
    officialMedia: () =>
      resolve<IOfficialOutboxRepository>(
        DI_TOKENS.OfficialOutboxRepository,
      ).purgeMedia(daysAgo(RETENTION_DAYS.officialMedia)),
    templateSyncs: () =>
      resolve<IMessageTemplatesRepository>(
        DI_TOKENS.MessageTemplatesRepository,
      ).purgeSyncs(failed),
    deadLetters: () =>
      resolve<IDeadLettersRepository>(DI_TOKENS.DeadLettersRepository).purge(
        failed,
      ),
    verificationPins: () =>
      resolve<IEmailVerificationPinRepository>(
        DI_TOKENS.EmailVerificationPinRepository,
      ).purgeExpired(daysAgo(RETENTION_DAYS.expiredCredentials)),
    passwordResetTokens: () =>
      resolve<IPasswordResetTokenRepository>(
        DI_TOKENS.PasswordResetTokenRepository,
      ).purgeExpired(daysAgo(RETENTION_DAYS.expiredCredentials)),
    rawPayloads: () =>
      resolve<IConversationsRepository>(
        DI_TOKENS.ConversationsRepository,
      ).clearRawInternal(daysAgo(RETENTION_DAYS.rawPayloads)),
    apiRequests: () =>
      resolve<IApiUsageRepository>(DI_TOKENS.ApiUsageRepository).purgeInternal(
        daysAgo(RETENTION_DAYS.apiRequests),
      ),
    // Uploads that every send had its time to copy.
    mediaUploads: () =>
      resolve<IMediaUploadsRepository>(
        DI_TOKENS.MediaUploadsRepository,
      ).purgeInternal(uploadsExpiredBefore(now)),
    // The files of what was deleted: a device, an account, a replaced photo.
    storedFiles: () => resolve(PurgeStoredFilesUseCase).execute(),
    // Only the tokens that end within days are read, and renewed at Meta.
    officialTokens: () => resolve(RenewOfficialTokensUseCase).execute(now),
    instagramTokens: () => resolve(RenewInstagramTokensUseCase).execute(now),
  };
}

/** Every name, whatever the moment. */
export const MAINTENANCE_TASK_NAMES: readonly string[] = Object.keys(
  maintenanceTasks(() => ({}) as never, new Date(0)),
);

export interface MaintenanceWork {
  name: string;
}

/** One job per task and day. A task that fails goes to the dead letters, and
 *  runs again the next night, or when redriven. */
export const MAINTENANCE_QUEUE: QueueDefinition<MaintenanceWork> = {
  name: "maintenance",
  schema: z.object({ name: z.string().min(1) }),
  key: ({ name }) => name,
  mode: "once",
  concurrency: 1,
  attempts: 3,
  backoffMs: 60_000,
};

/**
 * The nightly cleanup, and the renewal of the tokens of Meta. Every process
 * registers it; the queue sweep of a worker claims the tasks that are due,
 * which only one process gets.
 */
export function registerMaintenanceQueue(queues: IQueueProvider): void {
  const tasks = container.resolve<IMaintenanceTasksRepository>(
    DI_TOKENS.MaintenanceTasksRepository,
  );
  const deadLetters = container.resolve<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
  );
  const resolve: Resolve = (token) => container.resolve(token);
  const source: WorkSource<MaintenanceWork> = {
    claimPending: async (now, limit) =>
      (
        await tasks.claimDue(
          MAINTENANCE_TASK_NAMES,
          maintenanceDay(now),
          now,
          limit,
        )
      ).map((name) => ({ data: { name }, since: null })),
    fail: (failure) => deadLetters.record(failure),
    reopen: ({ name }) =>
      MAINTENANCE_TASK_NAMES.includes(name)
        ? tasks.reopen(name)
        : Promise.resolve(false),
    stateOf: ({ name }) =>
      MAINTENANCE_TASK_NAMES.includes(name)
        ? tasks.stateOf(name)
        : Promise.resolve("gone"),
  };
  queues.register(
    MAINTENANCE_QUEUE,
    async ({ data: { name } }) => {
      const now = new Date();
      const task = maintenanceTasks(resolve, now)[name];
      if (!task) return;
      const count = await task();
      await tasks.finish(name, count, new Date());
      if (count > 0) {
        logger.info({ task: name, count }, "nightly task done");
      }
    },
    source,
  );
}
