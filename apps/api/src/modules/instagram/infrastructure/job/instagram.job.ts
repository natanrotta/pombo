import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { CheckInstagramHealthUseCase } from "@modules/instagram/application/use-case/devices";
import { SendInstagramOutboxUseCase } from "@modules/instagram/application/use-case/messages";
import { ProcessInstagramWebhookUseCase } from "@modules/instagram/application/use-case/webhooks";
import type { IInstagramAccountsRepository } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type { IInstagramInteractionsRepository } from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import type { IInstagramInboxRepository } from "@modules/instagram/domain/repository/instagram-inbox-repository.interface";
import type { IInstagramOutboxRepository } from "@modules/instagram/domain/repository/instagram-outbox-repository.interface";
import {
  INSTAGRAM_EVENT_QUEUE,
  INSTAGRAM_HEALTH_QUEUE,
  INSTAGRAM_OUTBOX_QUEUE,
  type InstagramEventWork,
  type InstagramHealthWork,
  type InstagramOutboxWork,
} from "@modules/instagram/domain/value-object/instagram-queues";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import type {
  IQueueProvider,
  WorkSource,
} from "@shared/provider/queue-provider.interface";

/** How long something waits before the sweep announces it again. */
const OVERDUE_MS = 30_000;
/** Meta's limits are per account, and a check costs up to three calls. */
const HEALTH_INTERVAL_MS = 15 * 60 * 1000;
/** Far past the longest call to Meta: an answer still SENDING lost its result. */
const STALE_REPLY_MS = 2 * 60 * 1000;

const before = (now: Date, ms: number): Date => new Date(now.getTime() - ms);

export function registerInstagramQueues(queues: IQueueProvider): void {
  registerInbox(queues);
  registerOutbox(queues);
  registerHealth(queues);
}

function registerInbox(queues: IQueueProvider): void {
  const inbox = container.resolve<IInstagramInboxRepository>(
    DI_TOKENS.InstagramInboxRepository,
  );
  const source: WorkSource<InstagramEventWork> = {
    claimPending: async (now, limit) =>
      (await inbox.claimPendingEvents(before(now, OVERDUE_MS), now, limit)).map(
        ({ eventId, receivedAt }) => ({ data: { eventId }, since: receivedAt }),
      ),
    fail: (failure) => inbox.failEvent(failure),
    reopen: ({ eventId }) => inbox.reopenEvent(eventId, new Date()),
    stateOf: ({ eventId }) => inbox.eventState(eventId),
  };
  queues.register(
    INSTAGRAM_EVENT_QUEUE,
    ({ data }) =>
      container.resolve(ProcessInstagramWebhookUseCase).execute(data.eventId),
    source,
  );
}

/** A message always ends, because it expires. So this work never becomes
 *  failed: the sweep keeps trying it, and its dead letter closes by itself. */
function registerOutbox(queues: IQueueProvider): void {
  const outbox = container.resolve<IInstagramOutboxRepository>(
    DI_TOKENS.InstagramOutboxRepository,
  );
  const interactions = container.resolve<IInstagramInteractionsRepository>(
    DI_TOKENS.InstagramInteractionsRepository,
  );
  const deadLetters = container.resolve<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
  );
  const source: WorkSource<InstagramOutboxWork> = {
    claimPending: async (now, limit) => {
      await outbox.settleStale(now);
      await interactions.settleStaleRepliesInternal(
        before(now, STALE_REPLY_MS),
      );
      const chats = await outbox.listOverdue(before(now, OVERDUE_MS), limit);
      return chats.map((chatId) => ({ data: { chatId }, since: null }));
    },
    fail: (failure) => deadLetters.record(failure),
    reopen: async () => true,
    stateOf: async ({ chatId }) => {
      const next = await outbox.nextAttemptAt(chatId);
      // One that waits for its next attempt is doing fine.
      return next && next < before(new Date(), OVERDUE_MS) ? "pending" : "done";
    },
  };
  queues.register(
    INSTAGRAM_OUTBOX_QUEUE,
    async ({ data }) => {
      const next = await container
        .resolve(SendInstagramOutboxUseCase)
        .execute(data.chatId);
      if (!next) return;
      const wait = Math.max(next.getTime() - Date.now(), 0);
      await queues.announce(INSTAGRAM_OUTBOX_QUEUE, data, wait);
    },
    source,
  );
}

/** Nothing is lost when a check fails: there is another one soon. */
function registerHealth(queues: IQueueProvider): void {
  const accounts = container.resolve<IInstagramAccountsRepository>(
    DI_TOKENS.InstagramAccountsRepository,
  );
  const deadLetters = container.resolve<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
  );
  const source: WorkSource<InstagramHealthWork> = {
    claimPending: async (now, limit) =>
      (
        await accounts.claimHealthChecksInternal(
          before(now, HEALTH_INTERVAL_MS),
          now,
          limit,
        )
      ).map((deviceId) => ({ data: { deviceId }, since: null })),
    fail: (failure) => deadLetters.record(failure),
    reopen: ({ deviceId }) => accounts.existsInternal(deviceId),
    stateOf: async ({ deviceId }) =>
      (await accounts.existsInternal(deviceId)) ? "done" : "gone",
  };
  queues.register(
    INSTAGRAM_HEALTH_QUEUE,
    ({ data }) =>
      container.resolve(CheckInstagramHealthUseCase).execute(data.deviceId),
    source,
  );
}
