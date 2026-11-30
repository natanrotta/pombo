import type { WebhookEvent } from "../entity/webhook-event";

export interface WebhookRequest {
  url: string;
  /** The device's own secret, which signs the body. */
  secret: string;
  /** A `whsec_` secret created by the receiver. With it, the request is also
   *  signed as Standard Webhooks. */
  receiverSecret: string | null;
  event: WebhookEvent;
}

export type WebhookResult =
  | { ok: true; statusCode: number }
  | {
      ok: false;
      /** A later attempt may work. */
      retryable: boolean;
      statusCode: number | null;
      error: "timeout" | "network_error" | "blocked_url" | "http_error";
    };

/** Signs and POSTs an event ONCE. It never throws: the caller decides about the
 *  retries, which must survive a restart. */
export interface IWebhookSender {
  send(request: WebhookRequest): Promise<WebhookResult>;
}
