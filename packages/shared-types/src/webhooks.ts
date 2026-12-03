// ------------------------------------------------------------------
// Webhooks — deliveries that ran out of attempts, and the test of a URL.
// ------------------------------------------------------------------

import type { DeviceWebhookHook, DeviceWebhooks } from "./devices.js";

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

/** `POST /devices/:id/webhooks/test` body: sends a signed sample of the hook's
 *  event, marked `test: true`, to its saved URL. */
export interface TestWebhookRequestDTO {
  hook: DeviceWebhookHook;
}

/** Why a test was not accepted: no answer in time, no connection (a host that
 *  turns private by the time of the connection is one too), an address or a
 *  port refused before sending, or an answer outside 2xx (a redirect is one). */
export type WebhookTestError =
  "timeout" | "network_error" | "blocked_url" | "http_error";

/** `POST /devices/:id/webhooks/test` 200. The receiver's body is never read. */
export interface TestWebhookResponseDTO {
  /** The receiver answered 2xx. */
  delivered: boolean;
  /** `null` when there was no answer. */
  statusCode: number | null;
  /** `null` when it was delivered. */
  error: WebhookTestError | null;
  /** Only when it was delivered. */
  latencyMs: number | null;
}
