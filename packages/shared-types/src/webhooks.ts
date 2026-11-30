// ------------------------------------------------------------------
// Webhooks — deliveries that ran out of attempts.
// ------------------------------------------------------------------

import type { DeviceWebhooks } from "./devices.js";

/** `GET /devices/:id/webhook-deliveries` item, newest first. */
export interface WebhookDeliveryDTO {
  id: string;
  /** The webhook type in the POSTed body (`message.received`, …). */
  eventType: string;
  hook: keyof DeviceWebhooks;
  attempts: number;
  /** The last HTTP status; `null` when there was no answer. */
  lastStatusCode: number | null;
  /** `timeout`, `network_error`, `blocked_url`, `no_url`, `unreadable`
   *  (what was stored, or the receiver's secret) or `http_error`. */
  lastError: string | null;
  createdAt: string;
}
