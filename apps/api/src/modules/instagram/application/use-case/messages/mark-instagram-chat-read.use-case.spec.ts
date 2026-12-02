import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import {
  CHAT,
  DEVICE,
  seedInstagramChat,
} from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { mockInstagramInboxRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { MarkInstagramChatReadUseCase } from "./mark-instagram-chat-read.use-case";

function setup(chat: Record<string, unknown> = {}) {
  const context = makeInstagramContext();
  const conversations = new InMemoryConversationsRepository();
  seedInstagramChat(conversations, chat);
  const inbox = mockInstagramInboxRepository();
  inbox.markRead.mockResolvedValue(2);
  const sut = new MarkInstagramChatReadUseCase(
    context.instagram,
    conversations,
    inbox,
    context.graph,
    context.logger,
  );
  return { ...context, inbox, sut };
}

describe("MarkInstagramChatReadUseCase", () => {
  it("marks it here, and tells the person inside the window", async () => {
    const { sut, inbox, graph } = setup();
    expect(await sut.execute("account-1", DEVICE, CHAT)).toEqual({ read: 2 });
    expect(inbox.markRead).toHaveBeenCalledWith(DEVICE, CHAT, expect.any(Date));
    expect(graph.markSeen).toHaveBeenCalledWith(expect.anything(), "998877");
  });

  it("outside of the window, only here", async () => {
    const { sut, graph } = setup({
      windowClosesAt: new Date(Date.now() - 1000),
    });
    expect(await sut.execute("account-1", DEVICE, CHAT)).toEqual({ read: 2 });
    expect(graph.markSeen).not.toHaveBeenCalled();
  });

  it("a refusal of Meta still reads it here", async () => {
    const { sut, graph, logger } = setup();
    graph.markSeen.mockRejectedValue(new InstagramApiError(10, 2534022, null));
    expect(await sut.execute("account-1", DEVICE, CHAT)).toEqual({ read: 2 });
    expect(logger.warn).toHaveBeenCalled();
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
