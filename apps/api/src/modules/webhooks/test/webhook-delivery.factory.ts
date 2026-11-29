import {
  WebhookDelivery,
  type WebhookDeliveryProps,
} from "@modules/webhooks/domain/entity/webhook-delivery.entity";

let sequence = 0;

export function makeWebhookDelivery(
  overrides: Partial<WebhookDeliveryProps> = {},
): WebhookDelivery {
  sequence += 1;
  const deviceId = overrides.deviceId ?? "device-1";
  return new WebhookDelivery({
    id: `delivery-${sequence}`,
    deviceId,
    hook: "onMessageStatus",
    eventType: "message.status",
    event: {
      eventId: `evt_${deviceId}_${sequence}`,
      type: "message.status",
      deviceId,
      seq: sequence,
      timestamp: "2025-01-01T00:00:00.000Z",
      data: { messageId: "m", status: "READ", reason: null },
    },
    attempts: 1,
    lastStatusCode: null,
    lastError: null,
    createdAt: new Date("2025-01-01"),
    ...overrides,
  });
}
