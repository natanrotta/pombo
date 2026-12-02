import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { GetInboxSummaryUseCase } from "./get-inbox-summary.use-case";

describe("GetInboxSummaryUseCase", () => {
  it("counts the chats with news of the account only", async () => {
    const conversations = new InMemoryConversationsRepository("a");
    conversations.addChat({ deviceId: "d", jid: "1@lid", unreadCount: 3 });
    conversations.addChat({ deviceId: "d", jid: "2@lid", unreadCount: 0 });
    conversations.addChat({
      accountId: "b",
      deviceId: "x",
      jid: "3@lid",
      unreadCount: 1,
    });
    const sut = new GetInboxSummaryUseCase(conversations);
    const summary = await sut.execute("a");
    expect(summary.unreadChats).toBe(1);
    expect(Date.parse(summary.serverTime)).not.toBeNaN();
  });
});
