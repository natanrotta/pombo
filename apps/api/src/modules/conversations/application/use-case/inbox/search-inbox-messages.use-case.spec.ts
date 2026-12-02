import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { SearchInboxMessagesUseCase } from "./search-inbox-messages.use-case";

describe("SearchInboxMessagesUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository("a");
  const sut = new SearchInboxMessagesUseCase(devices, conversations);
  devices.seed({ id: "sales", accountId: "a" });
  devices.seed({ id: "foreign", accountId: "b" });
  conversations.addChat({ deviceId: "sales", jid: "1@lid", name: "Ana" });
  for (let hour = 1; hour <= 3; hour += 1) {
    conversations.addMessage({
      deviceId: "sales",
      chatJid: "1@lid",
      content: { text: `segue o orçamento ${hour}` },
      sentAt: new Date(Date.UTC(2026, 0, 1, hour)),
    });
  }
  conversations.addMessage({
    deviceId: "sales",
    chatJid: "1@lid",
    content: { text: "bom dia" },
  });
  conversations.addMessage({
    accountId: "b",
    deviceId: "foreign",
    chatJid: "9@lid",
    content: { text: "orçamento de outra conta" },
  });

  it("finds the messages of the account, newest first, with their chat", async () => {
    const page = await sut.execute("a", { query: "Orçamento", limit: 50 });
    expect(page.hits.map((hit) => hit.message.content?.text)).toEqual([
      "segue o orçamento 3",
      "segue o orçamento 2",
      "segue o orçamento 1",
    ]);
    expect(page.hits[0]?.chat).toMatchObject({
      deviceId: "sales",
      name: "Ana",
      jid: "1@lid",
    });
    expect(page.nextCursor).toBeNull();
  });

  it("goes on from where a page stopped", async () => {
    const first = await sut.execute("a", { query: "orçamento", limit: 2 });
    expect(first.hits).toHaveLength(2);
    const next = await sut.execute("a", {
      query: "orçamento",
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    expect(next.hits.map((hit) => hit.message.content?.text)).toEqual([
      "segue o orçamento 1",
    ]);
  });

  it("a search without words finds nothing, and a foreign device is not found", async () => {
    expect((await sut.execute("a", { query: "!!", limit: 5 })).hits).toEqual(
      [],
    );
    await expect(
      sut.execute("a", {
        query: "orçamento",
        deviceIds: ["foreign"],
        limit: 5,
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });
});
