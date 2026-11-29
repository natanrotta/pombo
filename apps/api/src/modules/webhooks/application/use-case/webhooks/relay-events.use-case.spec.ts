import type { DeviceWebhooks } from "@pingo/shared-types";
import { RelayEventsUseCase } from "./relay-events.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { InMemoryDeviceEventsRepository } from "@modules/events/test/in-memory-device-events.repository";
import type { FanOut } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import { mockWebhookDeliveriesRepository } from "@modules/webhooks/test/mock-webhook-deliveries.repository";
import { mockAppConfig, mockLoggerProvider } from "@test/mocks";

const url = "https://customer.example/hook";
const ALL_HOOKS: DeviceWebhooks = {
  onConnect: url,
  onDisconnect: url,
  onReceive: url,
  onMessageStatus: url,
  onSend: url,
  onAlert: url,
  onWaiting: url,
};

describe("RelayEventsUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let events: InMemoryDeviceEventsRepository;
  let conversations: InMemoryConversationsRepository;
  let deliveries: ReturnType<typeof mockWebhookDeliveriesRepository>;
  let sut: RelayEventsUseCase;
  let deviceId: string;
  const logger = mockLoggerProvider();

  const relay = async (relayedSeq = 0): Promise<FanOut> => {
    deliveries.findPendingStreams.mockResolvedValue([{ deviceId, relayedSeq }]);
    await sut.execute();
    return deliveries.fanOut.mock.lastCall![0];
  };
  const session = (
    status: Parameters<typeof events.append<"session.status">>[2]["status"],
    reason?: string,
  ): number =>
    events.append(deviceId, "session.status", {
      status,
      ...(reason ? { reason } : {}),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    devices = new InMemoryDevicesRepository();
    events = new InMemoryDeviceEventsRepository();
    conversations = new InMemoryConversationsRepository();
    deliveries = mockWebhookDeliveriesRepository();
    sut = new RelayEventsUseCase(
      deliveries,
      events,
      devices,
      conversations,
      mockAppConfig({ DISCONNECT_DEBOUNCE_MS: 5000 }),
      logger,
    );
    deviceId = devices.seed({
      webhookSecret: "secret",
      webhooks: ALL_HOOKS,
    }).id;
  });

  it.each([
    ["CONNECTED", undefined, "device.connected", "onConnect"],
    ["LOGGED_OUT", "logged_out", "device.logged_out", "onDisconnect"],
    ["REPLACED", "replaced", "device.stopped", "onDisconnect"],
    ["BANNED", "banned", "device.stopped", "onDisconnect"],
    ["NEEDS_OPERATOR", "stream_error", "device.stopped", "onDisconnect"],
    ["CONNECTING", "connection_lost", "device.disconnected", "onDisconnect"],
    ["DISCONNECTED", "paused", "device.disconnected", "onDisconnect"],
  ] as const)("%s (%s) becomes %s", async (status, reason, type, hook) => {
    session(status, reason);
    const { deliveries: created } = await relay();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ hook, event: { type } });
  });

  it.each([
    ["QR_PENDING", "pairing"],
    ["CONNECTING", "connecting"],
    ["CONNECTING", "pairing"],
    ["CONNECTING", "paired"],
  ] as const)("%s (%s) is not news", async (status, reason) => {
    session(status, reason);
    expect(await relay()).toMatchObject({ toSeq: 1, deliveries: [] });
  });

  it("chats that wait go to their own URL, with no content", async () => {
    const data = {
      reason: "chat_limit",
      chats: 10,
      waitingSince: "2025-01-01T00:00:00.000Z",
    } as const;
    events.append(deviceId, "chats.waiting", data);
    expect((await relay()).deliveries).toMatchObject([
      { hook: "onWaiting", event: { type: "chats.waiting", data } },
    ]);
  });

  it("holds a drop back, and a reconnection cancels the earlier ones", async () => {
    const before = Date.now();
    session("CONNECTING", "connection_lost");
    const dropped = await relay();
    expect(dropped.deliveries[0]!.notBefore.getTime()).toBeGreaterThanOrEqual(
      before + 5000,
    );
    expect(dropped.cancelDisconnectsBefore).toBeNull();

    const connectedSeq = session("CONNECTED");
    session("CONNECTING", "connection_lost");
    const batch = await relay(1);
    // The drop AFTER the reconnection must survive.
    expect(batch.cancelDisconnectsBefore).toBe(connectedSeq);
  });

  it("cancels drops even when nobody listens to the reconnection", async () => {
    devices.patch(deviceId, { webhooks: { ...ALL_HOOKS, onConnect: null } });
    const seq = session("CONNECTED");
    expect(await relay()).toMatchObject({
      deliveries: [],
      cancelDisconnectsBefore: seq,
    });
  });

  it("announces a message with who sent it and a short preview", async () => {
    conversations.addChat({ deviceId, jid: "ana@lid", phone: "5511" });
    const { id } = conversations.addMessage({
      deviceId,
      chatJid: "ana@lid",
      content: { text: "😀".repeat(200) },
    });
    events.append(deviceId, "message.received", {
      messageId: id,
      chatJid: "ana@lid",
      messageType: "text",
    });

    const { deliveries: created } = await relay();
    expect(created[0]!.event).toEqual({
      eventId: `evt_${deviceId}_1`,
      deviceId,
      seq: 1,
      timestamp: "2025-01-01T00:00:00.000Z",
      type: "message.received",
      data: {
        messageId: id,
        chatJid: "ana@lid",
        phone: "5511",
        senderName: "Ana",
        messageType: "text",
        preview: `${"😀".repeat(160)}…`, // cut between characters, not inside one
      },
    });
  });

  it("still announces a message that was already purged", async () => {
    events.append(deviceId, "message.received", {
      messageId: "gone",
      chatJid: "x@lid",
      messageType: "image",
    });
    const { deliveries: created } = await relay();
    expect(created[0]!.event.data).toMatchObject({
      messageId: "gone",
      preview: null,
      phone: null,
    });
  });

  it("does not decrypt a message nobody will receive", async () => {
    devices.patch(deviceId, { webhooks: { ...ALL_HOOKS, onReceive: null } });
    events.append(deviceId, "message.received", {
      messageId: "m",
      chatJid: "x@lid",
      messageType: "text",
    });
    const find = vi.spyOn(conversations, "findMessage");
    expect((await relay()).deliveries).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it("converts sends, statuses and alerts", async () => {
    events.append(deviceId, "message.sent", {
      messageId: "stored",
      chatJid: "x@lid",
      messageType: "text",
      origin: "pingo",
      outboxId: "o1",
    });
    events.append(deviceId, "message.sent", {
      messageId: "typed",
      chatJid: "x@lid",
      messageType: "text",
      origin: "phone",
    });
    events.append(deviceId, "message.status", {
      outboxId: "o1",
      status: "FAILED",
      reason: "expired",
    });
    events.append(deviceId, "device.alert", { kind: "phone_inactive" });

    const { deliveries: created } = await relay();
    expect(created.map(({ hook }) => hook)).toEqual([
      "onSend",
      "onSend",
      "onMessageStatus",
      "onAlert",
    ]);
    expect(created.map(({ event }) => event.data)).toMatchObject([
      { messageId: "o1", storedMessageId: "stored", origin: "pingo" },
      { messageId: null, storedMessageId: "typed", origin: "phone" },
      { messageId: "o1", status: "FAILED", reason: "expired" },
      { kind: "phone_inactive", reason: null, until: null },
    ]);
  });

  it("moves past everything when no webhook is set, or there is no secret", async () => {
    session("CONNECTED");
    devices.patch(deviceId, { webhookSecret: null });
    expect(await relay()).toMatchObject({ toSeq: 1, deliveries: [] });
  });

  it("skips a type it does not know, and goes on", async () => {
    events.append(deviceId, "something.new" as "device.alert", {
      kind: "phone_inactive",
    });
    session("CONNECTED");
    const batch = await relay();
    expect(batch.toSeq).toBe(2);
    expect(batch.deliveries).toHaveLength(1);
  });

  it("jumps ahead when the pending events were purged", async () => {
    session("CONNECTED");
    session("CONNECTED");
    events.purgeUpTo(deviceId, 2);
    expect(await relay()).toMatchObject({ fromSeq: 0, toSeq: 2 });
  });

  it("one broken device does not stop the others", async () => {
    session("CONNECTED");
    deliveries.findPendingStreams.mockResolvedValue([
      { deviceId: "broken", relayedSeq: 0 },
      { deviceId: "deleted", relayedSeq: 0 },
      { deviceId, relayedSeq: 0 },
    ]);
    const find = devices.findByIdInternal.bind(devices);
    vi.spyOn(devices, "findByIdInternal").mockImplementation((id) =>
      id === "broken" ? Promise.reject(new Error("boom")) : find(id),
    );

    await sut.execute();

    expect(deliveries.fanOut).toHaveBeenCalledTimes(1);
    expect(logger.error.mock.calls[0]![0]).toMatchObject({
      deviceId: "broken",
    });
    // And it goes to the end of the line, instead of always being first.
    expect(deliveries.postponeStream.mock.calls).toEqual([["broken"]]);
  });
});
