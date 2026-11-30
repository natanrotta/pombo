import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import { CheckOfficialHealthUseCase } from "@modules/whatsapp-official/application/use-case/devices";
import { SendOutboxUseCase } from "@modules/whatsapp-official/application/use-case/messages";
import { FetchTemplatePageUseCase } from "@modules/whatsapp-official/application/use-case/templates";
import { ProcessWebhookUseCase } from "@modules/whatsapp-official/application/use-case/webhooks";
import type {
  IMessageTemplatesRepository,
  TemplatePageKind,
} from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type { IOfficialInboxRepository } from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type { IOfficialOutboxRepository } from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import {
  HEALTH_QUEUE,
  type HealthWork,
  OUTBOX_QUEUE,
  type OutboxWork,
  TEMPLATE_FETCH_QUEUE,
  TEMPLATE_SAVE_QUEUE,
  type TemplatePageWork,
  WEBHOOK_EVENT_QUEUE,
  type WebhookEventWork,
} from "@modules/whatsapp-official/domain/value-object/official-queues";
import type {
  IQueueProvider,
  WorkSource,
} from "@shared/provider/queue-provider.interface";

/** How long something waits before the sweep announces it again. */
const OVERDUE_MS = 30_000;
/** Meta allows 200 calls per hour for a whole account. */
const HEALTH_INTERVAL_MS = 15 * 60 * 1000;

const before = (now: Date, ms: number): Date => new Date(now.getTime() - ms);

export function registerOfficialQueues(queues: IQueueProvider): void {
  registerInbox(queues);
  registerOutbox(queues);
  registerTemplates(queues);
  registerHealth(queues);
}

function registerInbox(queues: IQueueProvider): void {
  const inbox = container.resolve<IOfficialInboxRepository>(
    DI_TOKENS.OfficialInboxRepository,
  );
  const source: WorkSource<WebhookEventWork> = {
    claimPending: async (now, limit) =>
      (await inbox.claimPendingEvents(before(now, OVERDUE_MS), now, limit)).map(
        ({ eventId, receivedAt }) => ({
          data: { eventId },
          since: receivedAt,
        }),
      ),
    fail: (failure) => inbox.failEvent(failure),
    reopen: ({ eventId }) => inbox.reopenEvent(eventId, new Date()),
    stateOf: ({ eventId }) => inbox.eventState(eventId),
  };
  queues.register(
    WEBHOOK_EVENT_QUEUE,
    ({ data }) =>
      container.resolve(ProcessWebhookUseCase).execute(data.eventId),
    source,
  );
}

/** A message always ends, because it expires. So this work never becomes
 *  failed: the sweep keeps trying it, and its dead letter closes by itself. */
function registerOutbox(queues: IQueueProvider): void {
  const outbox = container.resolve<IOfficialOutboxRepository>(
    DI_TOKENS.OfficialOutboxRepository,
  );
  const deadLetters = container.resolve<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
  );
  const source: WorkSource<OutboxWork> = {
    claimPending: async (now, limit) => {
      await outbox.settleStale(now);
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
    OUTBOX_QUEUE,
    async ({ data }) => {
      const next = await container
        .resolve(SendOutboxUseCase)
        .execute(data.chatId);
      if (!next) return;
      const wait = Math.max(next.getTime() - Date.now(), 0);
      await queues.announce(OUTBOX_QUEUE, data, wait);
    },
    source,
  );
}

function registerTemplates(queues: IQueueProvider): void {
  const templates = container.resolve<IMessageTemplatesRepository>(
    DI_TOKENS.MessageTemplatesRepository,
  );
  const sourceOf = (kind: TemplatePageKind): WorkSource<TemplatePageWork> => ({
    claimPending: async (now, limit) =>
      (
        await templates.claimPendingPages(kind, before(now, OVERDUE_MS), limit)
      ).map(({ work, since }) => ({ data: work, since })),
    fail: (failure) => templates.failSync(failure, new Date()),
    reopen: ({ syncId }) => templates.reopenSync(syncId, new Date()),
    stateOf: ({ syncId }) => templates.syncState(syncId),
  });
  queues.register(
    TEMPLATE_FETCH_QUEUE,
    ({ data }) => container.resolve(FetchTemplatePageUseCase).execute(data),
    sourceOf("fetch"),
  );
  queues.register(
    TEMPLATE_SAVE_QUEUE,
    ({ data }) => templates.applyPage(data, new Date()),
    sourceOf("save"),
  );
}

/** Nothing is lost when a check fails: there is another one soon. */
function registerHealth(queues: IQueueProvider): void {
  const accounts = container.resolve<IOfficialAccountsRepository>(
    DI_TOKENS.OfficialAccountsRepository,
  );
  const deadLetters = container.resolve<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
  );
  const source: WorkSource<HealthWork> = {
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
    HEALTH_QUEUE,
    ({ data }) =>
      container.resolve(CheckOfficialHealthUseCase).execute(data.deviceId),
    source,
  );
}
