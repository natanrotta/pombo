import type { DeviceType } from "@pingo/shared-types";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { ErrorCodes } from "@shared/error/error-codes";
import { ChannelRegistry } from "./channel-registry.service";
import { chatKeyOf } from "./chat-target";

const registry = new ChannelRegistry([]);
const device = (type: DeviceType) => ({
  accountId: "account-1",
  id: "device-1",
  type,
});

describe("chatKeyOf", () => {
  let conversations: InMemoryConversationsRepository;

  beforeEach(() => {
    conversations = new InMemoryConversationsRepository();
    conversations.addChat({ deviceId: "device-1", jid: "ana@lid" });
  });

  it("passes a tool's key through", async () => {
    await expect(
      chatKeyOf(registry, conversations, device("WHATSAPP"), { key: "k" }),
    ).resolves.toBe("k");
  });

  it("keeps only the digits of a phone", async () => {
    await expect(
      chatKeyOf(registry, conversations, device("WHATSAPP_OFFICIAL"), {
        phone: "+55 (11) 99999-0000",
      }),
    ).resolves.toBe("5511999990000");
  });

  it("passes a jid to a channel that names chats by jid", async () => {
    await expect(
      chatKeyOf(registry, conversations, device("WHATSAPP"), {
        chatJid: "x@lid",
      }),
    ).resolves.toBe("x@lid");
  });

  it("refuses a jid on a channel that names chats by id", async () => {
    await expect(
      chatKeyOf(registry, conversations, device("INSTAGRAM"), {
        chatJid: "x@lid",
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED });
  });

  it("passes a chat id to a channel that names chats by id", async () => {
    await expect(
      chatKeyOf(registry, conversations, device("INSTAGRAM"), {
        chatId: "c-1",
      }),
    ).resolves.toBe("c-1");
  });

  it("finds the jid of a chat id, in the device", async () => {
    await expect(
      chatKeyOf(registry, conversations, device("WHATSAPP"), {
        chatId: chatIdOf("ana@lid"),
      }),
    ).resolves.toBe("ana@lid");
  });

  it("does not find a chat of another account", async () => {
    await expect(
      chatKeyOf(
        registry,
        conversations,
        { ...device("WHATSAPP"), accountId: "account-2" },
        { chatId: chatIdOf("ana@lid") },
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.CHAT_NOT_FOUND });
  });
});
