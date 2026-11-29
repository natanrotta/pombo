import { ListChatPreviewsUseCase } from "./list-chat-previews.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ListChatPreviewsUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository();
  const sut = new ListChatPreviewsUseCase(devices, conversations);
  const device = devices.seed({ accountId: "a" });

  it("shows the newest message of each chat, cut, and only of this device", async () => {
    const add = (
      deviceId: string,
      chatJid: string,
      text: string,
      day: number,
    ) =>
      conversations.addMessage({
        deviceId,
        chatJid,
        content: { text },
        sentAt: new Date(2025, 0, day),
      });
    conversations.addChat({ deviceId: device.id, jid: "1@lid" });
    conversations.addChat({ deviceId: device.id, jid: "2@lid" });
    add(device.id, "1@lid", "n".repeat(500), 2);
    add(device.id, "1@lid", "old", 1);
    add("other", "2@lid", "secret", 3);

    const [first, second] = await sut.execute("a", device.id, { limit: 50 });
    expect(first).toMatchObject({
      jid: "1@lid",
      lastMessage: { content: { text: "n".repeat(120) } },
    });
    expect(second).toMatchObject({ jid: "2@lid", lastMessage: null });
  });

  it("never reads another account's device", async () => {
    await expect(
      sut.execute("b", device.id, { limit: 50 }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });
});
