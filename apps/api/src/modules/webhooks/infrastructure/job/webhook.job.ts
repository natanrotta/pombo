import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { startRepeating } from "@core/service/background/start-repeating";
import type { IDeviceEventsListener } from "@modules/events/domain/provider/device-events-listener.interface";
import {
  DeliverWebhooksUseCase,
  RelayEventsUseCase,
} from "@modules/webhooks/application/use-case/webhooks";
import type { IWebhookDeliveriesRepository } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import type { DeliveryWork } from "@modules/webhooks/domain/value-object/delivery-work";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

/** How often the loop looks at the tables. A new event usually wakes it
 *  sooner: it is relayed in the next round, at most this late. */
export const WEBHOOKS_INTERVAL_MS = 1_000;
/** A stream that a process took, and did not move since, is taken again by
 *  any process after this: the one that took it may have died. */
export const RELAY_LEASE_MS = 30_000;
/** Streams that nobody woke, per round. */
export const RELAY_BATCH = 20;
/** URLs delivered at once by each process. Each one sends its deliveries in
 *  order, one at a time, so a slow URL holds only itself. */
export const DELIVERY_SLOTS = 32;

const keyOf = ({ deviceId, hook }: DeliveryWork): string =>
  `${deviceId}/${hook}`;

const errorName = (error: unknown): string =>
  error instanceof Error ? error.name : "unknown";

/**
 * The webhooks of the customers, in memory, over the tables: every round it
 * relays the new events of the devices into `webhook_delivery`, then starts
 * the URLs whose oldest delivery is due. Everything it knows is in Postgres,
 * so a restart loses nothing, and several processes share the work safely: a
 * fan-out only moves a stream from the position it read (exactly once), and a
 * delivery is claimed by an update that only one process wins, with a lease
 * (`claimNext`). The retries, the backoff, the dead ones and the signature are
 * `DeliverWebhooksUseCase`'s.
 */
export class WebhookLoop {
  /** Devices that told of new events since the last round. */
  private readonly woken = new Set<string>();
  /** The URLs being delivered by this process. */
  private readonly delivering = new Map<string, Promise<void>>();

  constructor(
    private readonly deliveries: IWebhookDeliveriesRepository,
    private readonly relay: Pick<RelayEventsUseCase, "execute">,
    private readonly deliver: Pick<DeliverWebhooksUseCase, "execute">,
    private readonly logger: Pick<ILoggerProvider, "error">,
  ) {}

  /** A device has new events: it is relayed in the next round. */
  wake(deviceId: string): void {
    this.woken.add(deviceId);
  }

  /** One round. It never waits for a delivery: those go on by themselves. */
  async run(now = new Date()): Promise<void> {
    const woken = [...this.woken];
    this.woken.clear();
    const claimed = await this.deliveries.claimPendingStreams(
      new Date(now.getTime() - RELAY_LEASE_MS),
      now,
      RELAY_BATCH,
    );
    for (const deviceId of new Set([...woken, ...claimed])) {
      try {
        // More than a turn's worth: it goes on in the next round.
        if (await this.relay.execute(deviceId)) this.woken.add(deviceId);
      } catch (error) {
        this.logger.error(
          { job: "webhooks", deviceId, error: errorName(error) },
          "the events of a device were not relayed",
        );
      }
    }
    await this.startDeliveries(now);
  }

  /** Waits for the deliveries in progress. */
  async drain(): Promise<void> {
    await Promise.all(this.delivering.values());
  }

  private async startDeliveries(now: Date): Promise<void> {
    if (this.delivering.size >= DELIVERY_SLOTS) return;
    // Enough for the free slots, past the URLs that this process has.
    const due = await this.deliveries.listOverdue(now, DELIVERY_SLOTS);
    for (const target of due) {
      if (this.delivering.size >= DELIVERY_SLOTS) return;
      const key = keyOf(target);
      if (this.delivering.has(key)) continue;
      const delivery = this.deliver
        .execute(target)
        .then(
          () => undefined,
          (error: unknown) => {
            this.logger.error(
              {
                job: "webhooks",
                deviceId: target.deviceId,
                hook: target.hook,
                error: errorName(error),
              },
              "the webhooks of a URL were not delivered",
            );
          },
        )
        .finally(() => this.delivering.delete(key));
      this.delivering.set(key, delivery);
    }
  }
}

/**
 * Starts the loop in this process, woken by every new event (from the
 * connector or the API), and returns how to stop it: no new round, then the
 * deliveries in progress end.
 */
export function startWebhookLoop(
  logger: Pick<ILoggerProvider, "error">,
): () => Promise<void> {
  const loop = new WebhookLoop(
    container.resolve<IWebhookDeliveriesRepository>(
      DI_TOKENS.WebhookDeliveriesRepository,
    ),
    container.resolve(RelayEventsUseCase),
    container.resolve(DeliverWebhooksUseCase),
    logger,
  );
  const unsubscribe = container
    .resolve<IDeviceEventsListener>(DI_TOKENS.DeviceEventsListener)
    .subscribe((deviceId) => loop.wake(deviceId));
  const stop = startRepeating(
    "webhooks",
    WEBHOOKS_INTERVAL_MS,
    () => loop.run(),
    logger,
  );
  return async () => {
    unsubscribe();
    await stop();
    await loop.drain();
  };
}
