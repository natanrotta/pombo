import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { CHAT_READ_RECEIPT_QUEUE } from "@modules/conversations/domain/value-object/read-receipt-queue";
import {
  CHAT,
  DEVICE,
  seedInstagramChat,
} from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { mockInstagramInboxRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider, mockQueueProvider } from "@test/mocks";
import { MarkInstagramChatReadUseCase } from "./mark-instagram-chat-read.use-case";

function setup(chat: Record<string, unknown> = {}) {
  const context = makeInstagramContext();
  const conversations = new InMemoryConversationsRepository();
  seedInstagramChat(conversations, chat);
  const inbox = mockInstagramInboxRepository();
  inbox.markRead.mockResolvedValue(2);
  const queues = mockQueueProvider();
  const logger = mockLoggerProvider();
  const sut = new MarkInstagramChatReadUseCase(
    context.instagram,
    conversations,
    inbox,
    queues,
    logger,
  );
  return { ...context, inbox, queues, logger, sut };
}

describe("MarkInstagramChatReadUseCase", () => {
  it("marks it here, then queues the receipt, without calling Instagram", async () => {
    const { sut, inbox, graph, queues } = setup();
    expect(await sut.execute("account-1", DEVICE, CHAT)).toEqual({ read: 2 });
    expect(inbox.markRead).toHaveBeenCalledWith(DEVICE, CHAT, expect.any(Date));
    const readAt = (inbox.markRead.mock.calls[0]![2] as Date).toISOString();
    expect(queues.announce).toHaveBeenCalledWith(CHAT_READ_RECEIPT_QUEUE, {
      chatId: CHAT,
      readAt,
    });
    expect(graph.markSeen).not.toHaveBeenCalled();
  });

  it("queue down keeps the read and answers OK", async () => {
    const { sut, inbox, queues, logger } = setup();
    queues.announce.mockRejectedValue(new Error("Redis is down"));

    await expect(sut.execute("account-1", DEVICE, CHAT)).resolves.toMatchObject(
      {
        read: expect.any(Number),
      },
    );
    expect(inbox.markRead).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: CHAT, error: "Redis is down" }),
      expect.any(String),
    );
  });

  it("queues nothing when nothing was unread", async () => {
    const { sut, inbox, queues } = setup();
    inbox.markRead.mockResolvedValue(0);
    expect(await sut.execute("account-1", DEVICE, CHAT)).toEqual({ read: 0 });
    expect(queues.announce).not.toHaveBeenCalled();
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
