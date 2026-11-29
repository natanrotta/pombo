import { ListMessagesUseCase } from "./list-messages.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ListMessagesUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository();
  const sut = new ListMessagesUseCase(devices, conversations);
  const device = devices.seed({ accountId: "a" });
  const chatJid = "1@lid";

  beforeAll(() => {
    conversations.addChat({ deviceId: device.id, jid: chatJid });
    // All in the same second, as a burst of messages is.
    for (let i = 0; i < 7; i++) {
      conversations.addMessage({ deviceId: device.id, chatJid });
    }
    conversations.addMessage({ deviceId: device.id, chatJid: "other@lid" });
  });

  it("pages through equal timestamps without skipping or repeating", async () => {
    const seen: string[] = [];
    let before: string | undefined;
    let pages = 0;
    do {
      const page = await sut.execute("a", device.id, {
        chatJid,
        before,
        limit: 3,
      });
      seen.push(...page.messages.map((message) => message.id));
      before = page.nextBefore ?? undefined;
      pages++;
    } while (before);

    expect(pages).toBe(3);
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });

  it("has no next page when the last one is exactly full", async () => {
    const page = await sut.execute("a", device.id, { chatJid, limit: 7 });
    expect(page.messages).toHaveLength(7);
    expect(page.nextBefore).toBeNull();
  });

  it.each(["garbage", "_", "abc_id", "123_"])(
    "refuses the position %j",
    async (before) => {
      await expect(
        sut.execute("a", device.id, { chatJid, before, limit: 3 }),
      ).rejects.toMatchObject({ code: ErrorCodes.BAD_REQUEST });
    },
  );

  it("tells an unknown chat from another account's device", async () => {
    await expect(
      sut.execute("a", device.id, { chatJid: "nope@lid", limit: 3 }),
    ).rejects.toMatchObject({ code: ErrorCodes.CHAT_NOT_FOUND });
    await expect(
      sut.execute("b", device.id, { chatJid, limit: 3 }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });
});
