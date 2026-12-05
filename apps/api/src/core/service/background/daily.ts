import { container, type InjectionToken } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { prisma } from "@core/database/prisma/prisma-client";
import type { IEmailVerificationPinRepository } from "@modules/auth/domain/repository/email-verification-pin-repository.interface";
import type { IPasswordResetTokenRepository } from "@modules/auth/domain/repository/password-reset-token-repository.interface";
import type { IConversationsRepository } from "@modules/conversations/domain/repository/conversations-repository.interface";
import type { IDeviceEventsRepository } from "@modules/events/domain/repository/device-events-repository.interface";
import { ExpireInstagramTokensUseCase } from "@modules/instagram/application/use-case/devices";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import { ExpireOfficialTokensUseCase } from "@modules/whatsapp-official/application/use-case/devices";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** The tasks run once a day at 03:00 in São Paulo, which keeps UTC−03:00 all
 *  year (no daylight saving since 2019): 06:00 UTC. */
export const DAILY_HOUR_UTC = 6;
/** Only one process runs them at a time (`pg_try_advisory_xact_lock`). */
export const DAILY_LOCK = 4_242_001;
/** Longer than every task together: the lock's transaction ends with it. */
const DAILY_TIMEOUT_MS = 30 * MINUTE_MS;

/** How long until the next run, from `now`. */
export const msUntilDaily = (now: Date): number => {
  const next = new Date(now);
  next.setUTCHours(DAILY_HOUR_UTC, 0, 0, 0);
  if (next.getTime() <= now.getTime()) next.setTime(next.getTime() + DAY_MS);
  return next.getTime() - now.getTime();
};

/**
 * How long each kind of row is kept. Messages (with their reactions and the
 * Instagram comments, which are messages) and chats are kept for good: nothing
 * here deletes them. The files of `POST /media` expire in the storage itself
 * (a lifecycle rule of the bucket, see DEPLOY.md).
 */
export const RETENTION_DAYS = {
  /** Work that is over: events, deliveries. */
  done: 7,
  /** A code or a link past its expiry is useless; a day keeps the trail. */
  expiredCredentials: 1,
  /** The provider's payload of a message whose file is settled (P15), and
   *  what a settled send sent. */
  rawPayloads: 30,
} as const;

type Resolve = <T>(token: InjectionToken<T>) => T;

/** Each task deletes one kind of row, in every account, and says how many.
 *  The last two delete nothing: they mark the devices whose token of Meta
 *  ended as without access, and say how many. Every one may run twice: a
 *  second run finds nothing left to do. */
export function dailyTasks(
  resolve: Resolve,
  now: Date,
): Record<string, () => Promise<number>> {
  const daysAgo = (days: number): Date =>
    new Date(now.getTime() - days * DAY_MS);
  const done = daysAgo(RETENTION_DAYS.done);
  return {
    events: () =>
      resolve<IDeviceEventsRepository>(DI_TOKENS.DeviceEventsRepository).purge(
        done,
      ),
    deliveries: () =>
      resolve<IWebhookDeliveriesRepository>(
        DI_TOKENS.WebhookDeliveriesRepository,
      ).purge(done),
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
    // The devices whose token ended lose access: only a new login renews it.
    officialTokens: () => resolve(ExpireOfficialTokensUseCase).execute(now),
    instagramTokens: () => resolve(ExpireInstagramTokensUseCase).execute(now),
  };
}

interface Logger {
  info(context: Record<string, unknown>, message: string): void;
  error(context: Record<string, unknown>, message: string): void;
}

/**
 * Runs every daily task, unless another process is running them: the lock is
 * held by a transaction that lasts as long as the tasks. One that fails is
 * logged, does not stop the others, and runs again the next day. False when
 * another process had them.
 */
export async function runDailyTasks(
  logger: Logger,
  now = new Date(),
): Promise<boolean> {
  const resolve: Resolve = (token) => container.resolve(token);
  return prisma.$transaction(
    async (tx) => {
      const [{ locked }] = await tx.$queryRaw<[{ locked: boolean }]>`
        SELECT pg_try_advisory_xact_lock(${DAILY_LOCK}) AS locked`;
      if (!locked) return false;
      for (const [name, task] of Object.entries(dailyTasks(resolve, now))) {
        try {
          const count = await task();
          if (count > 0) logger.info({ task: name, count }, "daily task done");
        } catch (error) {
          logger.error(
            {
              task: name,
              error: error instanceof Error ? error.name : "unknown",
            },
            "daily task failed; it runs again tomorrow",
          );
        }
      }
      return true;
    },
    { maxWait: MINUTE_MS, timeout: DAILY_TIMEOUT_MS },
  );
}

/**
 * Runs the daily tasks every day at 03:00 (São Paulo), in every process: the
 * lock leaves them to one. A process that is down then misses that day; each
 * task catches up the next one. Returns how to stop it, which waits for a run
 * in progress.
 */
export function startDaily(
  logger: Logger,
  run: (logger: Logger) => Promise<unknown> = runDailyTasks,
): () => Promise<void> {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<void> = Promise.resolve();

  const schedule = (): void => {
    timer = setTimeout(() => {
      current = run(logger)
        .then(
          () => undefined,
          (error: unknown) => {
            logger.error(
              {
                job: "daily",
                error: error instanceof Error ? error.name : "unknown",
              },
              "background job failed",
            );
          },
        )
        .finally(() => {
          if (!stopped) schedule();
        });
    }, msUntilDaily(new Date()));
    timer.unref();
  };
  schedule();

  return async () => {
    stopped = true;
    clearTimeout(timer);
    await current;
  };
}
