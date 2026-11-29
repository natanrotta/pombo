import { ListChatPreviewsUseCase } from "./list-chat-previews.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ListChatPreviewsUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository();
  const sut = new ListChatPreviewsUseCase(devices, conversations);
  const sales = devices.seed({ id: "sales", accountId: "a", name: "Sales" });
  const support = devices.seed({
    id: "support",
    accountId: "a",
    name: "Support",
  });
  const foreign = devices.seed({
    id: "foreign",
    accountId: "b",
    name: "Foreign",
  });

  // The same person talks to all of them.
  for (const { id } of [sales, support, foreign]) {
    conversations.addChat({ deviceId: id, jid: "1@lid" });
    conversations.addMessage({
      deviceId: id,
      chatJid: "1@lid",
      content: { text: `to ${id}` },
    });
  }

  const list = async (accountId: string, deviceId?: string) =>
    (await sut.execute(accountId, { deviceId, limit: 50 })).map((chat) => [
      chat.deviceId,
      chat.lastMessage?.content?.text,
    ]);

  it("lists every device of the account, and never another account's", async () => {
    const found = await list("a");
    expect(found).toHaveLength(2);
    expect(found).toEqual(
      expect.arrayContaining([
        ["sales", "to sales"],
        ["support", "to support"],
      ]),
    );
    expect(await list("nobody")).toEqual([]);
  });

  it("lists only the device asked for", async () => {
    expect(await list("a", "support")).toEqual([["support", "to support"]]);
  });

  it("never reads another account's device", async () => {
    await expect(list("a", "foreign")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
  });
});
