import { MarkChatReadUseCase } from "./mark-chat-read.use-case";
import { CHAT_READ_RECEIPT_QUEUE } from "@modules/conversations/domain/value-object/read-receipt-queue";
import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider, mockQueueProvider } from "@test/mocks";

function setup() {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository("a");
  const queues = mockQueueProvider();
  const logger = mockLoggerProvider();
  const sut = new MarkChatReadUseCase(devices, conversations, queues, logger);
  const device = devices.seed({ accountId: "a" });
  conversations.addChat({ deviceId: device.id, jid: "1@lid", unreadCount: 3 });
  return { devices, conversations, queues, logger, sut, device };
}

const inbound = (
  conversations: InMemoryConversationsRepository,
  deviceId: string,
  count: number,
): void => {
  for (let i = 0; i < count; i += 1) {
    conversations.addMessage({
      deviceId,
      chatJid: "1@lid",
      id: `in-${i}`,
      waMessageId: `wa-${i}`,
      fromMe: false,
    });
  }
};

describe("MarkChatReadUseCase", () => {
  it("reads every unread message in Pingo first, with no cap, then queues the receipt", async () => {
    const { sut, conversations, queues, device } = setup();
    inbound(conversations, device.id, 150);

    const result = await sut.execute("a", device.id, "1@lid");

    expect(result).toEqual({ read: 150 });
    const chat = await conversations.findChat("a", device.id, "1@lid");
    expect(chat?.toJSON().unreadCount).toBe(0);
    expect(queues.announce).toHaveBeenCalledTimes(1);
    expect(queues.announce).toHaveBeenCalledWith(CHAT_READ_RECEIPT_QUEUE, {
      chatId: chatIdOf("1@lid"),
      readAt: expect.any(String),
    });
  });

  it("reads whatever the session: the receipt is only queued, never awaited", async () => {
    const { sut, conversations, queues, device } = setup();
    inbound(conversations, device.id, 2);
    // `announce` never rejects; even a broken queue leaves the read saved.
    queues.announce.mockResolvedValue(undefined);
    await expect(sut.execute("a", device.id, "1@lid")).resolves.toEqual({
      read: 2,
    });
  });

  it("queue down keeps the read and answers OK", async () => {
    const { sut, conversations, queues, logger, device } = setup();
    inbound(conversations, device.id, 2);
    queues.announce.mockRejectedValue(new Error("Redis is down"));

    await expect(sut.execute("a", device.id, "1@lid")).resolves.toEqual({
      read: 2,
    });
    const chat = await conversations.findChat("a", device.id, "1@lid");
    expect(chat?.toJSON().unreadCount).toBe(0);
    expect(logger.error).toHaveBeenCalledWith(
      {
        queue: CHAT_READ_RECEIPT_QUEUE.name,
        chatId: chatIdOf("1@lid"),
        error: "Redis is down",
      },
      expect.any(String),
    );
  });

  it("queues nothing when everything is already read", async () => {
    const { sut, queues, device } = setup();
    expect(await sut.execute("a", device.id, "1@lid")).toEqual({ read: 0 });
    expect(queues.announce).not.toHaveBeenCalled();
  });

  it("respects the recipients of a limited token", async () => {
    const { sut, queues, device } = setup();
    await expect(
      sut.execute("a", device.id, "1@lid", ["2@lid"]),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    expect(queues.announce).not.toHaveBeenCalled();
    await expect(
      sut.execute("a", device.id, "1@lid", ["1@lid"]),
    ).resolves.toBeDefined();
  });

  it("is only for an unofficial device", async () => {
    const { sut, devices } = setup();
    const { id } = devices.seedOfficial({ accountId: "a" });
    await expect(sut.execute("a", id, "1@lid")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_TYPE_MISMATCH,
    });
  });

  it("reads nothing of an unknown chat or another account", async () => {
    const { sut, conversations, queues, device } = setup();
    inbound(conversations, device.id, 1);
    await expect(sut.execute("a", device.id, "2@lid")).rejects.toMatchObject({
      code: ErrorCodes.CHAT_NOT_FOUND,
    });
    await expect(sut.execute("b", device.id, "1@lid")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(queues.announce).not.toHaveBeenCalled();
  });
});
