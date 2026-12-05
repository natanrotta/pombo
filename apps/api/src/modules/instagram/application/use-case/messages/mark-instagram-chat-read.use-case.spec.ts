import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import {
  CHAT,
  DEVICE,
  seedInstagramChat,
} from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { mockInstagramInboxRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";
import { MarkInstagramChatReadUseCase } from "./mark-instagram-chat-read.use-case";

function setup(chat: Record<string, unknown> = {}) {
  const context = makeInstagramContext();
  const conversations = new InMemoryConversationsRepository();
  seedInstagramChat(conversations, chat);
  const inbox = mockInstagramInboxRepository();
  inbox.markRead.mockResolvedValue(2);
  const receipts = { execute: vi.fn().mockResolvedValue(undefined) };
  const logger = mockLoggerProvider();
  const sut = new MarkInstagramChatReadUseCase(
    context.instagram,
    conversations,
    inbox,
    receipts,
    logger,
  );
  return { ...context, inbox, receipts, logger, sut };
}

describe("MarkInstagramChatReadUseCase", () => {
  it("marks it here, then receipts the receipt, without calling Instagram", async () => {
    const { sut, inbox, graph, receipts } = setup();
    expect(await sut.execute("account-1", DEVICE, CHAT)).toEqual({ read: 2 });
    expect(inbox.markRead).toHaveBeenCalledWith(DEVICE, CHAT, expect.any(Date));
    const readAt = (inbox.markRead.mock.calls[0]![2] as Date).toISOString();
    expect(receipts.execute).toHaveBeenCalledWith({
      chatId: CHAT,
      readAt,
    });
    expect(graph.markSeen).not.toHaveBeenCalled();
  });

  it("a receipt that fails keeps the read and answers OK", async () => {
    const { sut, inbox, receipts, logger } = setup();
    receipts.execute.mockRejectedValue(new Error("the channel is down"));

    await expect(sut.execute("account-1", DEVICE, CHAT)).resolves.toMatchObject(
      {
        read: expect.any(Number),
      },
    );
    expect(inbox.markRead).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalled());
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: CHAT, error: "Error" }),
      expect.any(String),
    );
  });

  it("receipts nothing when nothing was unread", async () => {
    const { sut, inbox, receipts } = setup();
    inbox.markRead.mockResolvedValue(0);
    expect(await sut.execute("account-1", DEVICE, CHAT)).toEqual({ read: 0 });
    expect(receipts.execute).not.toHaveBeenCalled();
  });

  it("a token limited to other chats cannot", async () => {
    await expect(
      setup().sut.execute("account-1", DEVICE, CHAT, ["other"]),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
  });

  it("an unknown chat does not exist", async () => {
    await expect(
      setup().sut.execute(
        "account-1",
        DEVICE,
        "3f1c2f0e-0000-4000-8000-000000000999",
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.CHAT_NOT_FOUND });
  });
});
