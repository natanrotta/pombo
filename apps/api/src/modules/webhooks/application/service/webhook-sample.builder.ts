import { randomUUID } from "node:crypto";
import type { DeviceWebhookHook } from "@pingo/shared-types";
import type { AnyDevice } from "@modules/devices/domain/entity/official-device.entity";
import type {
  WebhookData,
  WebhookEvent,
  WebhookType,
} from "@modules/webhooks/domain/entity/webhook-event";

/** Every id of a sample: it points to nothing. */
const SAMPLE_ID = "00000000-0000-0000-0000-000000000000";
const SAMPLE_PHONE = "5511999999999";

type Sample = {
  [T in WebhookType]: { type: T; data: WebhookData[T] };
}[WebhookType];

/**
 * A made-up event of the hook, in the exact shape the device's real ones have
 * (an official or Instagram device has no JID, Instagram no phone), so the
 * receiver can be tried before anything happens. It carries `test: true`, a
 * fresh `eventId` and `seq: 0`, and never a real message or person.
 */
export function buildSampleWebhookEvent(
  device: AnyDevice,
  hook: DeviceWebhookHook,
  now: Date,
): WebhookEvent {
  return {
    eventId: `evt_test_${randomUUID()}`,
    deviceId: device.id,
    seq: 0,
    timestamp: now.toISOString(),
    test: true,
    ...sampleOf(device, hook, now),
  } as WebhookEvent;
}

function sampleOf(
  device: AnyDevice,
  hook: DeviceWebhookHook,
  now: Date,
): Sample {
  const chatJid =
    device.type === "WHATSAPP" ? `${SAMPLE_PHONE}@s.whatsapp.net` : null;
  const phone = device.type === "INSTAGRAM" ? null : SAMPLE_PHONE;
  const ref = { chatId: SAMPLE_ID, messageId: SAMPLE_ID };
  switch (hook) {
    case "onConnect":
      return {
        type: "device.connected",
        // Never the device's own number: a sample carries no real person.
        data: { identifier: SAMPLE_PHONE },
      };
    case "onDisconnect":
      return { type: "device.disconnected", data: { reason: "test" } };
    case "onReceive":
      return {
        type: "message.received",
        data: {
          ...ref,
          chatJid,
          phone,
          senderName: "Pingo",
          messageType: "text",
          preview: "Teste do Pingo",
        },
      };
    case "onSend":
      return {
        type: "message.sent",
        data: {
          messageId: SAMPLE_ID,
          storedMessageId: SAMPLE_ID,
          chatId: SAMPLE_ID,
          chatJid,
          phone,
          messageType: "text",
          origin: "pingo",
        },
      };
    case "onMessageStatus":
      return {
        type: "message.status",
        data: { messageId: SAMPLE_ID, status: "READ", reason: null },
      };
    case "onWaiting":
      return {
        type: "chats.waiting",
        data: {
          reason: "chat_limit",
          chats: 1,
          waitingSince: now.toISOString(),
        },
      };
    case "onComment":
      return {
        type: "comment.received",
        data: {
          interactionId: SAMPLE_ID,
          kind: "COMMENT",
          mediaId: null,
          ...ref,
        },
      };
    case "onMention":
      return {
        type: "mention.received",
        data: { interactionId: SAMPLE_ID, mediaId: null, ...ref },
      };
  }
}
