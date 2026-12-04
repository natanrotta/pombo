import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import { CheckOfficialHealthUseCase } from "@modules/whatsapp-official/application/use-case/devices";
import { FetchTemplatePageUseCase } from "@modules/whatsapp-official/application/use-case/templates";
import type { IMessageTemplatesRepository } from "@modules/whatsapp-official/domain/repository/message-templates-repository.interface";
import type { IOfficialAccountsRepository } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import {
  HEALTH_QUEUE,
  type HealthWork,
  TEMPLATE_FETCH_QUEUE,
  type TemplatePageWork,
} from "@modules/whatsapp-official/domain/value-object/official-queues";
import type {
  IQueueProvider,
  WorkSource,
} from "@shared/provider/queue-provider.interface";

/** How long something waits before the sweep announces it again. */
const OVERDUE_MS = 30_000;

const before = (now: Date, ms: number): Date => new Date(now.getTime() - ms);

export function registerOfficialQueues(queues: IQueueProvider): void {
  registerTemplates(queues);
  registerHealth(queues);
}

function registerTemplates(queues: IQueueProvider): void {
  const templates = container.resolve<IMessageTemplatesRepository>(
    DI_TOKENS.MessageTemplatesRepository,
  );
  const source: WorkSource<TemplatePageWork> = {
    claimPending: async (now, limit) =>
      (await templates.listPendingPages(before(now, OVERDUE_MS), limit)).map(
        ({ work, since }) => ({ data: work, since }),
      ),
    fail: (failure) => templates.failSync(failure, new Date()),
    reopen: ({ syncId }) => templates.reopenSync(syncId, new Date()),
    stateOf: ({ syncId }) => templates.syncState(syncId),
  };
  queues.register(
    TEMPLATE_FETCH_QUEUE,
    ({ data }) => container.resolve(FetchTemplatePageUseCase).execute(data),
    source,
  );
}

/** The checks that Meta's webhook asks for, when something of an account
 *  changes. Nothing checks by the clock: a person asks for a check on the
 *  device's page. */
function registerHealth(queues: IQueueProvider): void {
  const accounts = container.resolve<IOfficialAccountsRepository>(
    DI_TOKENS.OfficialAccountsRepository,
  );
  const deadLetters = container.resolve<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
  );
  const source: WorkSource<HealthWork> = {
    claimPending: async (now, limit) =>
      (await accounts.claimHealthChecksInternal(now, limit)).map(
        (deviceId) => ({ data: { deviceId }, since: null }),
      ),
    fail: (failure) => deadLetters.record(failure),
    reopen: ({ deviceId }) => accounts.existsInternal(deviceId),
    stateOf: async ({ deviceId }) =>
      (await accounts.existsInternal(deviceId)) ? "done" : "gone",
  };
  queues.register(
    HEALTH_QUEUE,
    async ({ data }) => {
      await container
        .resolve(CheckOfficialHealthUseCase)
        .execute(data.deviceId);
    },
    source,
  );
}
