import { DEVICE_TYPE_WEBHOOKS } from "@pingo/shared-types";
import {
  makeDevice,
  makeInstagramDevice,
  makeOfficialDevice,
} from "@modules/devices/test/device.factory";
import { buildSampleWebhookEvent } from "./webhook-sample.builder";

const NOW = new Date("2025-01-01T12:00:00Z");

/** The event each hook carries, as `RelayEventsUseCase` routes them. */
const EVENT_OF = {
  onConnect: "device.connected",
  onDisconnect: "device.disconnected",
  onReceive: "message.received",
  onSend: "message.sent",
  onMessageStatus: "message.status",
  onWaiting: "chats.waiting",
  onComment: "comment.received",
  onMention: "mention.received",
} as const;

describe("buildSampleWebhookEvent", () => {
  const devices = {
    WHATSAPP: makeDevice(),
    WHATSAPP_OFFICIAL: makeOfficialDevice(),
    INSTAGRAM: makeInstagramDevice(),
  };

  it.each(
    Object.entries(DEVICE_TYPE_WEBHOOKS).flatMap(([type, hooks]) =>
      hooks.map((hook) => [type as keyof typeof devices, hook] as const),
    ),
  )("%s · %s carries its own event, marked as a test", (type, hook) => {
    const device = devices[type];
    const event = buildSampleWebhookEvent(device, hook, NOW);
    expect(event).toMatchObject({
      type: EVENT_OF[hook],
      deviceId: device.id,
      seq: 0,
      test: true,
      timestamp: NOW.toISOString(),
    });
  });

  it("never carries the device's own number", () => {
    const device = makeDevice({ identifier: "5511988887777" });
    const event = buildSampleWebhookEvent(device, "onConnect", NOW);
    expect(event.data).toEqual({ identifier: "5511999999999" });
    expect(event.eventId).toMatch(/^evt_test_/);
  });

  it("gives every sample its own eventId", () => {
    const device = devices.WHATSAPP;
    const first = buildSampleWebhookEvent(device, "onReceive", NOW);
    const second = buildSampleWebhookEvent(device, "onReceive", NOW);
    expect(first.eventId).not.toBe(second.eventId);
  });

  it("has a JID only on WhatsApp, and a phone everywhere but Instagram", () => {
    const data = (type: keyof typeof devices) =>
      buildSampleWebhookEvent(devices[type], "onReceive", NOW).data;
    expect(data("WHATSAPP")).toMatchObject({
      chatJid: expect.stringContaining("@s.whatsapp.net") as string,
      phone: expect.any(String) as string,
    });
    expect(data("WHATSAPP_OFFICIAL")).toMatchObject({ chatJid: null });
    expect(data("INSTAGRAM")).toMatchObject({ chatJid: null, phone: null });
  });
});
