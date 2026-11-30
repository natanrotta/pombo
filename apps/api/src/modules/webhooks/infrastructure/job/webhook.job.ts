import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import type { IDeviceEventsListener } from "@modules/events/domain/provider/device-events-listener.interface";
import type { IDeadLettersRepository } from "@modules/queues/domain/repository/dead-letters-repository.interface";
import {
  DeliverWebhooksUseCase,
  RelayEventsUseCase,
} from "@modules/webhooks/application/use-case/webhooks";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import {
  DEVICE_EVENTS_QUEUE,
  type DeliveryWork,
  type DeviceEventsWork,
  WEBHOOK_DELIVERY_QUEUE,
} from "@modules/webhooks/domain/value-object/webhook-queues";
import type {
  IQueueProvider,
  WorkSource,
} from "@shared/provider/queue-provider.interface";

/** How long something waits before the sweep announces it again. */
const OVERDUE_MS = 15_000;

/**
 * What a customer's URL is owed, for both types of device. Skipping an event
 * would break the order, so this work never becomes failed: the sweep keeps
 * trying it, and its dead letter closes by itself when it finally works.
 */
export function registerWebhookQueues(queues: IQueueProvider): void {
  const deliveries = container.resolve<IWebhookDeliveriesRepository>(
    DI_TOKENS.WebhookDeliveriesRepository,
  );
  const deadLetters = container.resolve<IDeadLettersRepository>(
    DI_TOKENS.DeadLettersRepository,
  );

  const events: WorkSource<DeviceEventsWork> = {
    claimPending: async (now, limit) => {
      const before = new Date(now.getTime() - OVERDUE_MS);
      const ids = await deliveries.claimPendingStreams(before, now, limit);
      return ids.map((deviceId) => ({ data: { deviceId }, since: null }));
    },
    fail: (failure) => deadLetters.record(failure),
    reopen: async () => true,
    stateOf: async ({ deviceId }) => {
      const stream = await deliveries.findStream(deviceId);
      if (!stream) return "gone";
      return stream.relayedSeq < stream.lastSeq ? "pending" : "done";
    },
  };
  queues.register(
    DEVICE_EVENTS_QUEUE,
    async ({ data }) => {
      const hasMore = await container
        .resolve(RelayEventsUseCase)
        .execute(data.deviceId);
      if (hasMore) await queues.announce(DEVICE_EVENTS_QUEUE, data);
    },
    events,
  );

  const urls: WorkSource<DeliveryWork> = {
    claimPending: async (now, limit) => {
      const overdue = await deliveries.listOverdue(
        new Date(now.getTime() - OVERDUE_MS),
        limit,
      );
      return overdue.map((data) => ({ data, since: null }));
    },
    fail: (failure) => deadLetters.record(failure),
    reopen: async () => true,
    stateOf: async (data) => {
      const next = await deliveries.nextAttemptAt(data);
      // One that waits for its next attempt is doing fine.
      return next && next.getTime() < Date.now() - OVERDUE_MS
        ? "pending"
        : "done";
    },
  };
  queues.register(
    WEBHOOK_DELIVERY_QUEUE,
    async ({ data }) => {
      const next = await container
        .resolve(DeliverWebhooksUseCase)
        .execute(data);
      if (!next) return;
      await queues.announce(
        WEBHOOK_DELIVERY_QUEUE,
        data,
        Math.max(next.getTime() - Date.now(), 0),
      );
    },
    urls,
  );
}

/** Turns each new event, from the connector or from the API, into a job. */
export function listenToDeviceEvents(queues: IQueueProvider): void {
  container
    .resolve<IDeviceEventsListener>(DI_TOKENS.DeviceEventsListener)
    .subscribe((deviceId) => {
      void queues.announce(DEVICE_EVENTS_QUEUE, { deviceId });
    });
}
