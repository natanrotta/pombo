import { MarkChatReadUseCase } from "./mark-chat-read.use-case";
import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";

function setup() {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository("a");
  const receipts = { execute: vi.fn().mockResolvedValue(undefined) };
  const logger = mockLoggerProvider();
  const sut = new MarkChatReadUseCase(devices, conversations, receipts, logger);
  const device = devices.seed({ accountId: "a" });
  conversations.addChat({ deviceId: device.id, jid: "1@lid", unreadCount: 3 });
  return { devices, conversations, receipts, logger, sut, device };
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
  it("reads every unread message in Pingo first, with no cap, then receipts the receipt", async () => {
    const { sut, conversations, receipts, device } = setup();
    inbound(conversations, device.id, 150);

    const result = await sut.execute("a", device.id, "1@lid");

    expect(result).toEqual({ read: 150 });
    const chat = await conversations.findChat("a", device.id, "1@lid");
    expect(chat?.toJSON().unreadCount).toBe(0);
    expect(receipts.execute).toHaveBeenCalledTimes(1);
    expect(receipts.execute).toHaveBeenCalledWith({
      chatId: chatIdOf("1@lid"),
      readAt: expect.any(String),
    });
  });

  it("reads whatever the session: the receipt is never awaited", async () => {
    const { sut, conversations, receipts, device } = setup();
    inbound(conversations, device.id, 2);
    // A receipt that never ends does not hold the request.
    receipts.execute.mockReturnValue(new Promise(() => undefined));
    await expect(sut.execute("a", device.id, "1@lid")).resolves.toEqual({
      read: 2,
    });
  });

  it("a receipt that fails keeps the read and answers OK", async () => {
    const { sut, conversations, receipts, logger, device } = setup();
    inbound(conversations, device.id, 2);
    receipts.execute.mockRejectedValue(new Error("the channel is down"));

    await expect(sut.execute("a", device.id, "1@lid")).resolves.toEqual({
      read: 2,
    });
    const chat = await conversations.findChat("a", device.id, "1@lid");
    expect(chat?.toJSON().unreadCount).toBe(0);
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalled());
    expect(logger.warn).toHaveBeenCalledWith(
      {
        chatId: chatIdOf("1@lid"),
        error: "Error",
      },
      expect.any(String),
    );
  });

  it("receipts nothing when everything is already read", async () => {
    const { sut, receipts, device } = setup();
    expect(await sut.execute("a", device.id, "1@lid")).toEqual({ read: 0 });
    expect(receipts.execute).not.toHaveBeenCalled();
  });

  it("respects the recipients of a limited token", async () => {
    const { sut, receipts, device } = setup();
    await expect(
      sut.execute("a", device.id, "1@lid", ["2@lid"]),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    expect(receipts.execute).not.toHaveBeenCalled();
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
    const { sut, conversations, receipts, device } = setup();
    inbound(conversations, device.id, 1);
    await expect(sut.execute("a", device.id, "2@lid")).rejects.toMatchObject({
      code: ErrorCodes.CHAT_NOT_FOUND,
    });
    await expect(sut.execute("b", device.id, "1@lid")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(receipts.execute).not.toHaveBeenCalled();
  });
});
