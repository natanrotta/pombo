import type { DeviceWebhooks } from "@pingo/shared-types";
import { RelayEventsUseCase } from "./relay-events.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { InMemoryDeviceEventsRepository } from "@modules/events/test/in-memory-device-events.repository";
import type { FanOut } from "@modules/webhooks/domain/repository/webhook-deliveries-repository.interface";
import { mockWebhookDeliveriesRepository } from "@modules/webhooks/test/mock-webhook-deliveries.repository";
import { WEBHOOK_DELIVERY_QUEUE } from "@modules/webhooks/domain/value-object/webhook-queues";
import { mockAppConfig, mockQueueProvider } from "@test/mocks";

const url = "https://customer.example/hook";
const ALL_HOOKS: DeviceWebhooks = {
  onConnect: url,
  onDisconnect: url,
  onReceive: url,
  onMessageStatus: url,
  onSend: url,
  onWaiting: url,
  onComment: null,
  onMention: null,
};

describe("RelayEventsUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let events: InMemoryDeviceEventsRepository;
  let conversations: InMemoryConversationsRepository;
  let deliveries: ReturnType<typeof mockWebhookDeliveriesRepository>;
  let sut: RelayEventsUseCase;
  let deviceId: string;
  const queues = mockQueueProvider();

  const relay = async (relayedSeq = 0): Promise<FanOut> => {
    const { lastSeq } = await events.getRange(deviceId);
    deliveries.findStream
      .mockResolvedValueOnce({ relayedSeq, lastSeq })
      .mockResolvedValue({ relayedSeq: lastSeq, lastSeq });
    expect(await sut.execute(deviceId)).toBe(false);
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
    conversations = new InMemoryConversationsRepository("a");
    deliveries = mockWebhookDeliveriesRepository();
    sut = new RelayEventsUseCase(
      deliveries,
      events,
      devices,
      conversations,
      queues,
      mockAppConfig({ DISCONNECT_DEBOUNCE_MS: 5000 }),
    );
    deviceId = devices.seed({
      accountId: "a",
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
      chatId: "chat-ana@lid",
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
        chatId: "chat-ana@lid",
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
      chatId: "chat-x@lid",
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
      chatId: "chat-x@lid",
      chatJid: "x@lid",
      messageType: "text",
    });
    const find = vi.spyOn(conversations, "findMessages");
    expect((await relay()).deliveries).toEqual([]);
    expect(find).toHaveBeenCalledWith("a", deviceId, []);
  });

  it("converts sends and statuses", async () => {
    events.append(deviceId, "message.sent", {
      messageId: "stored",
      chatId: "chat-x@lid",
      chatJid: "x@lid",
      messageType: "text",
      origin: "pingo",
      outboxId: "o1",
    });
    events.append(deviceId, "message.sent", {
      messageId: "typed",
      chatId: "chat-x@lid",
      chatJid: "x@lid",
      messageType: "text",
      origin: "phone",
    });
    events.append(deviceId, "message.status", {
      outboxId: "o1",
      status: "FAILED",
      reason: "expired",
    });

    const { deliveries: created } = await relay();
    expect(created.map(({ hook }) => hook)).toEqual([
      "onSend",
      "onSend",
      "onMessageStatus",
    ]);
    expect(created.map(({ event }) => event.data)).toMatchObject([
      { messageId: "o1", storedMessageId: "stored", origin: "pingo" },
      { messageId: null, storedMessageId: "typed", origin: "phone" },
      { messageId: "o1", status: "FAILED", reason: "expired" },
    ]);
    expect(created[2]!.event.data).not.toHaveProperty("messageType");
  });

  it("tells that a status is of a reaction we sent, which is no message", async () => {
    events.append(deviceId, "message.status", {
      outboxId: "r1",
      status: "FAILED",
      reason: "expired",
      messageType: "reaction",
    });

    const { deliveries: created } = await relay();
    expect(created.map(({ event }) => event.data)).toEqual([
      {
        messageId: "r1",
        status: "FAILED",
        reason: "expired",
        messageType: "reaction",
      },
    ]);
  });

  it("has no webhook for alerts, and moves past them", async () => {
    events.append(deviceId, "device.alert", { kind: "phone_inactive" });
    events.append(deviceId, "official.status", {
      status: "CREDENTIALS_INVALID",
      reason: "auth_invalid",
    });
    expect(await relay()).toMatchObject({ toSeq: 2, deliveries: [] });
    expect(queues.announce).not.toHaveBeenCalled();
  });

  it("sends a reaction where the messages of its side go, never as a message", async () => {
    conversations.addChat({ deviceId, jid: "x@lid", phone: "5511" });
    const reaction = {
      chatId: "chat-x@lid",
      chatJid: "x@lid",
      messageId: "stored",
      targetWaMessageId: "WA1",
      emoji: "👍",
      fromMe: false,
      sender: "x@lid",
      senderName: "Ana",
    };
    events.append(deviceId, "message.reaction", reaction);
    events.append(deviceId, "message.reaction", {
      ...reaction,
      emoji: "",
      fromMe: true,
      sender: null,
      senderName: null,
      outboxId: "o1",
    });

    const { deliveries: created } = await relay();
    expect(created.map(({ hook, event }) => [hook, event.type])).toEqual([
      ["onReceive", "message.reaction"],
      ["onSend", "message.reaction"],
    ]);
    expect(created.map(({ event }) => event.data)).toEqual([
      { ...reaction, phone: "5511", outboxId: null },
      {
        ...reaction,
        phone: "5511",
        emoji: "",
        fromMe: true,
        sender: null,
        senderName: null,
        outboxId: "o1",
      },
    ]);
  });

  it("drops a reaction whose side has no URL", async () => {
    devices.patch(deviceId, { webhooks: { ...ALL_HOOKS, onSend: null } });
    events.append(deviceId, "message.reaction", {
      chatId: "chat-x@lid",
      chatJid: "x@lid",
      messageId: null,
      targetWaMessageId: "WA1",
      emoji: "👍",
      fromMe: true,
      sender: null,
      senderName: null,
    });
    expect(await relay()).toMatchObject({ toSeq: 1, deliveries: [] });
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

  it("announces each URL once, when its first delivery can leave", async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      session("CONNECTING", "connection_lost");
      events.append(deviceId, "message.status", {
        outboxId: "o1",
        status: "SERVER_ACK",
      });
      events.append(deviceId, "message.status", {
        outboxId: "o1",
        status: "DELIVERY_ACK",
      });
      await relay();
      expect(queues.announce.mock.calls).toEqual([
        [WEBHOOK_DELIVERY_QUEUE, { deviceId, hook: "onDisconnect" }, 5000],
        [WEBHOOK_DELIVERY_QUEUE, { deviceId, hook: "onMessageStatus" }, 0],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads what a batch points to all at once", async () => {
    conversations.addChat({ deviceId, jid: "ana@lid" });
    for (let i = 0; i < 5; i++) {
      const { id } = conversations.addMessage({ deviceId, chatJid: "ana@lid" });
      events.append(deviceId, "message.received", {
        messageId: id,
        chatId: "chat-ana@lid",
        chatJid: "ana@lid",
        messageType: "text",
      });
    }
    const findMessages = vi.spyOn(conversations, "findMessages");
    const findChats = vi.spyOn(conversations, "findChatsById");
    expect((await relay()).deliveries).toHaveLength(5);
    expect(findMessages).toHaveBeenCalledTimes(1);
    expect(findChats).toHaveBeenCalledTimes(1);
  });

  it("an official device has its own events, and no jid", async () => {
    const official = devices.seedOfficial({
      accountId: "a",
      webhookSecret: "secret",
      webhooks: ALL_HOOKS,
    });
    deviceId = official.id;
    const error = {
      reason: "window_closed",
      code: 131047,
      details: null,
      action: "choose_template",
    } as const;
    events.append(deviceId, "message.received", {
      messageId: "m",
      chatId: "c",
      chatJid: null,
      messageType: "text",
    });
    events.append(deviceId, "message.status", {
      outboxId: "o",
      status: "FAILED",
      reason: "window_closed",
      error,
    });

    const { deliveries: created } = await relay();
    expect(created.map(({ hook, event }) => [hook, event.data])).toMatchObject([
      ["onReceive", { chatId: "c", chatJid: null }],
      ["onMessageStatus", { messageId: "o", error }],
    ]);
  });

  it("an Instagram device sends comments and mentions to their own URLs, with ids only", async () => {
    deviceId = devices.seedInstagram({
      accountId: "a",
      webhookSecret: "secret",
      webhooks: {
        ...ALL_HOOKS,
        onComment: "https://customer.example/comments",
        onMention: "https://customer.example/mentions",
      },
    }).id;
    events.append(deviceId, "message.updated", {
      messageId: "m",
      chatId: "c",
      chatJid: null,
      messageType: "text",
      change: "deleted",
    });
    events.append(deviceId, "interaction.received", {
      interactionId: "i-1",
      kind: "LIVE_COMMENT",
      mediaId: "p1",
      chatId: "c-1",
      messageId: "m-1",
    });
    events.append(deviceId, "interaction.received", {
      interactionId: "i-2",
      kind: "MENTION",
      mediaId: "p2",
      chatId: null,
      messageId: null,
    });

    const { deliveries: created } = await relay();
    expect(
      created.map(({ hook, event }) => [hook, event.type, event.data]),
    ).toEqual([
      [
        "onReceive",
        "message.updated",
        { messageId: "m", chatId: "c", change: "deleted" },
      ],
      [
        "onComment",
        "comment.received",
        {
          interactionId: "i-1",
          kind: "LIVE_COMMENT",
          mediaId: "p1",
          chatId: "c-1",
          messageId: "m-1",
        },
      ],
      [
        "onMention",
        "mention.received",
        { interactionId: "i-2", mediaId: "p2", chatId: null, messageId: null },
      ],
    ]);
  });

  it("announces a comment to a job the delivery queue accepts", async () => {
    deviceId = devices.seedInstagram({
      accountId: "a",
      webhookSecret: "secret",
      webhooks: { ...ALL_HOOKS, onComment: "https://customer.example/c" },
    }).id;
    events.append(deviceId, "interaction.received", {
      interactionId: "i-1",
      kind: "COMMENT",
      mediaId: "p1",
      chatId: "c-1",
      messageId: "m-1",
    });

    await relay();
    expect(queues.announce.mock.calls).toEqual([
      [WEBHOOK_DELIVERY_QUEUE, { deviceId, hook: "onComment" }, 0],
    ]);
    const [, job] = queues.announce.mock.calls[0]!;
    expect(WEBHOOK_DELIVERY_QUEUE.schema.safeParse(job).success).toBe(true);
  });

  it("without their URLs, comments and mentions go nowhere", async () => {
    deviceId = devices.seedInstagram({
      accountId: "a",
      webhookSecret: "secret",
      webhooks: ALL_HOOKS,
    }).id;
    events.append(deviceId, "interaction.received", {
      interactionId: "i-1",
      kind: "COMMENT",
      mediaId: null,
      chatId: null,
      messageId: null,
    });
    expect(await relay()).toMatchObject({ toSeq: 1, deliveries: [] });
  });

  it("gives its turn away when the device has too much", async () => {
    session("CONNECTED");
    deliveries.findStream.mockResolvedValue({ relayedSeq: 0, lastSeq: 9999 });
    expect(await sut.execute(deviceId)).toBe(true);
  });

  it("does nothing for a deleted device", async () => {
    deliveries.findStream.mockResolvedValue({ relayedSeq: 0, lastSeq: 1 });
    expect(await sut.execute("deleted")).toBe(false);
    expect(deliveries.fanOut).not.toHaveBeenCalled();
  });
});
