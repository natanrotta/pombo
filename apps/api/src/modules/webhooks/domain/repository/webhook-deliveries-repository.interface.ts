import type { DeviceWebhooks } from "@pingo/shared-types";
import { WebhookDelivery } from "../entity/webhook-delivery.entity";
import type { WebhookEvent } from "../entity/webhook-event";
import type { DeliveryWork } from "../value-object/delivery-work";

export interface NewDelivery {
  hook: keyof DeviceWebhooks;
  event: WebhookEvent;
  /** Held back until then, so a short drop can still be cancelled. */
  notBefore: Date;
}

export interface FanOut {
  deviceId: string;
  /** The position the events were read from. */
  fromSeq: number;
  /** The position after them. */
  toSeq: number;
  deliveries: NewDelivery[];
  /** The session came back: drop a `device.disconnected` still held back, in
   *  this batch or a previous one, with a lower seq than this. */
  cancelDisconnectsBefore: number | null;
}

/** The outbound webhooks: a table that the delivery loop works through. */
export interface IWebhookDeliveriesRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  /** Deliveries that ran out of attempts, newest first. */
  listDead(
    accountId: string,
    deviceId: string,
    limit: number,
  ): Promise<WebhookDelivery[]>;
  /** Queues a dead delivery again; null when there is none. */
  resend(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<DeliveryWork | null>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** How far the fan-out of a device got; null when it has no events. */
  findStream(
    deviceId: string,
  ): Promise<{ relayedSeq: number; lastSeq: number } | null>;
  /** Streams with events to relay that nobody moved since `before` (the
   *  lease). They then count as moved, so another process skips them (SKIP
   *  LOCKED) until the lease ends. */
  claimPendingStreams(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<string[]>;
  /**
   * Creates the deliveries and moves the position, in one transaction, only if
   * the position is still `fromSeq`. That makes the fan-out exactly-once, even
   * with several API processes. Returns false when another one got there first.
   */
  fanOut(batch: FanOut): Promise<boolean>;
  /**
   * Takes the oldest pending delivery of a URL, if it is due, counting the
   * attempt now and hiding it until `leaseUntil`. If the process dies, it comes
   * back after the lease. The ones after it wait, so each URL gets its events in
   * order.
   */
  claimNext(
    target: DeliveryWork,
    leaseUntil: Date,
  ): Promise<WebhookDelivery | null>;
  /** When the oldest pending one can be tried; null when there is none. */
  nextAttemptAt(target: DeliveryWork): Promise<Date | null>;
  /** The URLs whose oldest pending delivery was due before `before`, the longest
   *  wait first: what the delivery loop starts. */
  listOverdue(before: Date, limit: number): Promise<DeliveryWork[]>;
  markDelivered(id: string, statusCode: number): Promise<void>;
  /** `retryAt: null` gives up and keeps it as dead. */
  markFailed(
    id: string,
    failure: { statusCode: number | null; error: string; retryAt: Date | null },
  ): Promise<void>;
  purge(before: Date): Promise<number>;
}
