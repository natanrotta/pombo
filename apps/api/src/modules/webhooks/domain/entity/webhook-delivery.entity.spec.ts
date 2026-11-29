import { makeWebhookDelivery } from "@modules/webhooks/test/webhook-delivery.factory";

describe("WebhookDelivery", () => {
  it("serializes what explains the failure, never the payload", () => {
    const json = makeWebhookDelivery({
      id: "w1",
      attempts: 8,
      lastStatusCode: 503,
      lastError: "http_error",
    }).toJSON();
    expect(json).toEqual({
      id: "w1",
      eventType: "message.status",
      hook: "onMessageStatus",
      attempts: 8,
      lastStatusCode: 503,
      lastError: "http_error",
      createdAt: "2025-01-01T00:00:00.000Z",
    });
  });
});
