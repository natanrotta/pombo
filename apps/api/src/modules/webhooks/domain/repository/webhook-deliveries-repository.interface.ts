import type { DeviceWebhooks } from "@pingo/shared-types";
import { WebhookDelivery } from "../entity/webhook-delivery.entity";
import type { WebhookEvent } from "../entity/webhook-event";

/** A device whose log has events that were not fanned out yet. */
export interface PendingStream {
  deviceId: string;
  relayedSeq: number;
}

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

/** The durable queue of outbound webhooks. */
export interface IWebhookDeliveriesRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  /** Deliveries that ran out of attempts, newest first. */
  listDead(
    accountId: string,
    deviceId: string,
    limit: number,
  ): Promise<WebhookDelivery[]>;
  /** Queues a dead delivery again; false when there is none. */
  resend(accountId: string, deviceId: string, id: string): Promise<boolean>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  findPendingStreams(limit: number): Promise<PendingStream[]>;
  /** Sends a stream that failed to the end of the line. */
  postponeStream(deviceId: string): Promise<void>;
  /**
   * Creates the deliveries and moves the position, in one transaction, only if
   * the position is still `fromSeq`. That makes the fan-out exactly-once, even
   * with several API processes. Returns false when another one got there first.
   */
  fanOut(batch: FanOut): Promise<boolean>;
  /**
   * Takes deliveries that are due, counting the attempt now and hiding them
   * until `leaseUntil`. If the process dies, they come back after the lease.
   * At most one per device and hook, so each URL gets its events in order.
   */
  claimDue(limit: number, leaseUntil: Date): Promise<WebhookDelivery[]>;
  markDelivered(id: string, statusCode: number): Promise<void>;
  /** `retryAt: null` gives up and keeps it as dead. */
  markFailed(
    id: string,
    failure: { statusCode: number | null; error: string; retryAt: Date | null },
  ): Promise<void>;
  purge(before: Date): Promise<number>;
}
