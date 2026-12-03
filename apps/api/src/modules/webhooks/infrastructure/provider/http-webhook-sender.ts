import { inject, injectable } from "tsyringe";
import { Agent } from "undici";
import { isAllowedWebhookPort } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import type {
  IWebhookSender,
  WebhookRequest,
  WebhookResult,
} from "@modules/webhooks/domain/provider/webhook-sender.interface";
import type { AppConfig } from "@shared/provider/app-config.interface";
import {
  assertSafeOutboundUrl,
  PrivateAddressError,
  safeLookup,
  UnresolvedHostError,
} from "@shared/util/ssrf-guard";
import { signWebhook, standardWebhookHeaders } from "./hmac-signer";

/**
 * Every webhook connects through this agent: the socket's own DNS lookup is
 * `safeLookup`, so the address checked is the address connected to.
 */
export const webhookDispatcher = new Agent({ connect: { lookup: safeLookup } });

/**
 * Signs and POSTs one webhook, once.
 *
 * SSRF posture (SEC-C6): the customer typed the URL. Before EVERY attempt its
 * host is resolved and must point only at public addresses, on 443 or a port
 * from 1024 up (`blocked_url`, a clear refusal). The connection then resolves
 * it again, through `webhookDispatcher`, and refuses a host that turned private
 * in between (DNS rebinding): that one fails as a `network_error`. Redirects
 * are never followed: one could lead to an internal address after the check.
 */
@injectable()
export class HttpWebhookSender implements IWebhookSender {
  constructor(
    @inject(DI_TOKENS.AppConfig)
    private readonly config: AppConfig,
  ) {}

  async send({
    url,
    secret,
    receiverSecret,
    event,
  }: WebhookRequest): Promise<WebhookResult> {
    try {
      if (!isAllowedWebhookPort(new URL(url))) {
        return failure("blocked_url", false);
      }
      await assertSafeOutboundUrl(url);
    } catch (error) {
      // Only a DNS failure is worth another try. Retrying a private address
      // would just hold back the next deliveries of this URL.
      return failure("blocked_url", error instanceof UnresolvedHostError);
    }

    // The body that is signed is the body that is sent, byte by byte. The
    // signed time is the one of this attempt, not of the event: receivers refuse
    // old signatures, and a retry can come hours later.
    const body = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Event-Id": event.eventId,
          "X-Signature": signWebhook(body, timestamp, secret),
          "X-Timestamp": String(timestamp),
          ...(receiverSecret &&
            standardWebhookHeaders(
              event.eventId,
              body,
              timestamp,
              receiverSecret,
            )),
        },
        body,
        signal: AbortSignal.timeout(this.config.WEBHOOK_TIMEOUT_MS),
        redirect: "manual",
        // Node's `fetch` is undici's: it takes its dispatcher.
        dispatcher: webhookDispatcher,
      });
      // Frees the connection. The answer is never read, so never logged.
      await response.body?.cancel();
      return response.ok
        ? { ok: true, statusCode: response.status }
        : failure("http_error", isRetryable(response.status), response.status);
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      // A host that turned private is no network blip: like the guard's
      // refusal, another try would only hold back the next deliveries.
      const rebound =
        error instanceof Error && error.cause instanceof PrivateAddressError;
      return failure(timedOut ? "timeout" : "network_error", !rebound);
    }
  }
}

const isRetryable = (status: number): boolean =>
  status === 408 || status === 429 || status >= 500;

const failure = (
  error: Extract<WebhookResult, { ok: false }>["error"],
  retryable: boolean,
  statusCode: number | null = null,
): WebhookResult => ({ ok: false, error, retryable, statusCode });
