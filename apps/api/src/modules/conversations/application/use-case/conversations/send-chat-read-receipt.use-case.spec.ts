import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import type { IChannel } from "@modules/conversations/domain/provider/channel.interface";
import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { SendChatReadReceiptUseCase } from "./send-chat-read-receipt.use-case";

const READ_AT = new Date("2025-01-02T10:00:00.000Z");

function setup() {
  const conversations = new InMemoryConversationsRepository("a");
  const sendReadReceipt = vi.fn().mockResolvedValue(undefined);
  const channels = new ChannelRegistry([
    { type: "WHATSAPP", sendReadReceipt } as unknown as IChannel,
    { type: "INSTAGRAM" } as unknown as IChannel,
  ]);
  const sut = new SendChatReadReceiptUseCase(conversations, channels);
  conversations.addChat({ deviceId: "d", jid: "1@g.us" });
  return { conversations, sendReadReceipt, sut };
}

const work = { chatId: chatIdOf("1@g.us"), readAt: READ_AT.toISOString() };

describe("SendChatReadReceiptUseCase", () => {
  it("sends the receipt of what was read in that mark or later, the newest first", async () => {
    const { conversations, sendReadReceipt, sut } = setup();
    // Read in an earlier mark: its receipt was that mark's.
    conversations.addMessage({
      deviceId: "d",
      chatJid: "1@g.us",
      waMessageId: "old",
      sentAt: new Date("2025-01-01T09:00:00Z"),
      readAt: new Date("2025-01-01T09:30:00Z"),
    });
    const first = conversations.addMessage({
      deviceId: "d",
      chatJid: "1@g.us",
      waMessageId: "w1",
      sentAt: new Date("2025-01-02T09:00:00Z"),
      readAt: READ_AT,
    });
    conversations.setSender(first.id, "ana@lid");
    conversations.addMessage({
      deviceId: "d",
      chatJid: "1@g.us",
      waMessageId: "w2",
      sentAt: new Date("2025-01-02T09:01:00Z"),
      readAt: READ_AT,
    });
    conversations.addMessage({
      deviceId: "d",
      chatJid: "1@g.us",
      waMessageId: "mine",
      fromMe: true,
      readAt: READ_AT,
    });

    await sut.execute(work);

    expect(sendReadReceipt).toHaveBeenCalledWith({
      accountId: "a",
      deviceId: "d",
      chatId: chatIdOf("1@g.us"),
      jid: "1@g.us",
      igsid: null,
      windowClosesAt: null,
      messages: [
        { waMessageId: "w2", senderJid: null },
        { waMessageId: "w1", senderJid: "ana@lid" },
      ],
    });
  });

  it("does nothing when nothing read is left or the chat is gone", async () => {
    const { sendReadReceipt, sut } = setup();
    await sut.execute(work);
    await sut.execute({ ...work, chatId: "gone" });
    expect(sendReadReceipt).not.toHaveBeenCalled();
  });

  it("lets an error of the provider reach the queue, which tries again", async () => {
    const { conversations, sendReadReceipt, sut } = setup();
    conversations.addMessage({
      deviceId: "d",
      chatJid: "1@g.us",
      readAt: READ_AT,
    });
    const error = new Error("down");
    sendReadReceipt.mockRejectedValue(error);
    await expect(sut.execute(work)).rejects.toBe(error);
  });

  it("skips a channel that sends no receipts", async () => {
    const conversations = new InMemoryConversationsRepository("a");
    conversations.addChat({ deviceId: "d", jid: null, type: "INSTAGRAM" });
    conversations.addMessage({ deviceId: "d", chatJid: null, readAt: READ_AT });
    const sut = new SendChatReadReceiptUseCase(
      conversations,
      new ChannelRegistry([{ type: "INSTAGRAM" } as unknown as IChannel]),
    );
    await expect(
      sut.execute({ chatId: chatIdOf(null), readAt: READ_AT.toISOString() }),
    ).resolves.toBeUndefined();
  });
});
