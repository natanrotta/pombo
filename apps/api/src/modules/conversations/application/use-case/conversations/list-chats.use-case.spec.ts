import { ListChatsUseCase } from "./list-chats.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ListChatsUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository("a");
  const sut = new ListChatsUseCase(devices, conversations);
  const device = devices.seed({ accountId: "a" });

  beforeAll(() => {
    conversations.addChat({ deviceId: device.id, jid: "1@lid", name: "Ana" });
    conversations.addChat({ deviceId: device.id, jid: "2@lid", name: "Beto" });
    conversations.addChat({ deviceId: "other", jid: "3@lid", name: "Ana" });
  });

  it("lists only this device's chats, filtered by the search", async () => {
    expect(await sut.execute("a", device.id, { limit: 50 })).toHaveLength(2);
    const found = await sut.execute("a", device.id, {
      search: "ana",
      limit: 50,
    });
    expect(found.map((chat) => chat.jid)).toEqual(["1@lid"]);
  });

  it("each type of device is only listed for its own API", async () => {
    const { id } = devices.seedOfficial({ accountId: "a" });
    conversations.addChat({
      id: "official-1",
      type: "WHATSAPP_OFFICIAL",
      deviceId: id,
      jid: null,
      phone: "5511999990000",
    });
    const limit = { limit: 50 };
    expect(
      await sut.execute("a", id, limit, "WHATSAPP_OFFICIAL"),
    ).toMatchObject([
      { id: "official-1", type: "WHATSAPP_OFFICIAL", jid: null },
    ]);
    for (const wrong of [
      sut.execute("a", id, limit),
      sut.execute("a", device.id, limit, "WHATSAPP_OFFICIAL"),
    ]) {
      await expect(wrong).rejects.toMatchObject({
        code: ErrorCodes.DEVICE_TYPE_MISMATCH,
      });
    }
  });

  it("never reads another account's device", async () => {
    await expect(
      sut.execute("b", device.id, { limit: 50 }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });
});
