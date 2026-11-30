import { SearchMessagesUseCase } from "./search-messages.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("SearchMessagesUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let conversations: InMemoryConversationsRepository;
  let sut: SearchMessagesUseCase;
  let deviceId: string;

  const add = (text: string, chatJid = "1@lid", device = deviceId): string =>
    conversations.addMessage({ deviceId: device, chatJid, content: { text } })
      .id;

  beforeEach(() => {
    devices = new InMemoryDevicesRepository();
    conversations = new InMemoryConversationsRepository();
    sut = new SearchMessagesUseCase(devices, conversations);
    deviceId = devices.seed({ accountId: "a" }).id;
  });

  it("ignores case and other devices, and can stay in one chat", async () => {
    const first = add("O PREÇO subiu");
    const second = add("qual o preço?", "2@lid");
    add("preço", "1@lid", "another-device");
    add("nada");

    const all = await sut.execute("a", deviceId, { query: "Preço", limit: 10 });
    expect(all.map((message) => message.id).sort()).toEqual(
      [first, second].sort(),
    );
    for (const jid of ["1@lid", "2@lid"]) {
      conversations.addChat({ deviceId, jid });
    }
    const one = await sut.execute("a", deviceId, {
      query: "preço",
      chatJid: "2@lid",
      limit: 10,
    });
    expect(one.map((message) => message.id)).toEqual([second]);
  });

  it("finds nothing in a chat that does not exist", async () => {
    add("preço", "9@lid", "another-device");
    conversations.addChat({ deviceId: "another-device", jid: "9@lid" });
    add("preço");
    const list = vi.spyOn(conversations, "listMessages");
    expect(
      await sut.execute("a", deviceId, {
        query: "preço",
        chatJid: "9@lid",
        limit: 10,
      }),
    ).toEqual([]);
    // Without a chat, it would read every chat of the device.
    expect(list).not.toHaveBeenCalled();
  });

  it("looks past the first batch, and stops at the limit", async () => {
    const oldest = add("agulha");
    for (let i = 0; i < 600; i++) add("palha");
    const list = vi.spyOn(conversations, "listMessages");

    const found = await sut.execute("a", deviceId, {
      query: "agulha",
      limit: 10,
    });
    expect(found.map((message) => message.id)).toEqual([oldest]);
    expect(list).toHaveBeenCalledTimes(2);

    list.mockClear();
    expect(
      await sut.execute("a", deviceId, { query: "palha", limit: 5 }),
    ).toHaveLength(5);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("has a ceiling on how much one search reads", async () => {
    const message = conversations.addMessage({ deviceId, chatJid: "1@lid" });
    const list = vi
      .spyOn(conversations, "listMessages")
      .mockResolvedValue(Array.from({ length: 500 }, () => message));

    expect(
      await sut.execute("a", deviceId, { query: "nada disso", limit: 5 }),
    ).toEqual([]);
    expect(list).toHaveBeenCalledTimes(10);
  });

  it("searches an official device only when asked to, by the chat's id", async () => {
    const official = devices.seedOfficial({ accountId: "a" }).id;
    conversations.addChat({
      id: "chat-1",
      type: "WHATSAPP_OFFICIAL",
      deviceId: official,
      jid: null,
    });
    const inChat = (chatId: string) =>
      conversations.addMessage({
        deviceId: official,
        chatJid: null,
        chatId,
        content: { text: "preço" },
      }).id;
    const found = inChat("chat-1");
    inChat("chat-2");
    const search = (chatId: string) =>
      sut.execute(
        "a",
        official,
        { query: "preço", chatId, limit: 10 },
        "WHATSAPP_OFFICIAL",
      );
    expect((await search("chat-1")).map(({ id }) => id)).toEqual([found]);
    expect(await search("another")).toEqual([]);
    await expect(
      sut.execute("a", official, { query: "preço", limit: 10 }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_TYPE_MISMATCH });
  });

  it("never searches another account's device", async () => {
    await expect(
      sut.execute("b", deviceId, { query: "oi", limit: 10 }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });
});
