import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { ErrorCodes } from "@shared/error/error-codes";
import { DeleteChatUseCase } from "./delete-chat.use-case";

const NOW = new Date("2026-12-03T12:00:00.000Z");

describe("DeleteChatUseCase", () => {
  let conversations: InMemoryConversationsRepository;
  let useCase: DeleteChatUseCase;
  const chatId = chatIdOf("ana@lid");

  beforeEach(() => {
    conversations = new InMemoryConversationsRepository();
    conversations.addChat({ deviceId: "d1", jid: "ana@lid", unreadCount: 2 });
    useCase = new DeleteChatUseCase(conversations);
  });

  it("takes the chat out of the inbox and its counts", async () => {
    await useCase.execute("account-1", chatId, NOW);

    expect(conversations.isDeleted(chatId)).toBe(true);
    const page = await conversations.listInbox("account-1", {
      tab: "all",
      limit: 10,
    });
    expect(page.chats).toEqual([]);
    await expect(conversations.countUnreadChats("account-1")).resolves.toBe(0);
  });

  it("keeps the chat itself: a send still finds it", async () => {
    await useCase.execute("account-1", chatId, NOW);
    await expect(
      conversations.findChat("account-1", "d1", "ana@lid"),
    ).resolves.not.toBeNull();
  });

  it("is idempotent", async () => {
    await useCase.execute("account-1", chatId, NOW);
    await expect(useCase.execute("account-1", chatId, NOW)).resolves.toBe(
      undefined,
    );
  });

  it("never deletes a chat of another account", async () => {
    await expect(
      useCase.execute("account-2", chatId, NOW),
    ).rejects.toMatchObject({ code: ErrorCodes.CHAT_NOT_FOUND });
    expect(conversations.isDeleted(chatId)).toBe(false);
  });
});
