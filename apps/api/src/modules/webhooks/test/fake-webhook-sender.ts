import type {
  IWebhookSender,
  WebhookRequest,
  WebhookResult,
} from "@modules/webhooks/domain/provider/webhook-sender.interface";

/** Records what would be POSTed and answers with `result`. */
export class FakeWebhookSender implements IWebhookSender {
  readonly sent: WebhookRequest[] = [];
  result: WebhookResult = { ok: true, statusCode: 200 };

  async send(request: WebhookRequest): Promise<WebhookResult> {
    this.sent.push(request);
    return this.result;
  }
}
