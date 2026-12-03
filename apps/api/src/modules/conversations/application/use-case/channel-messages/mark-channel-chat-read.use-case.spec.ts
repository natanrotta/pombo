import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { fakeChannel } from "@modules/conversations/test/fake-channel";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  MarkChannelChatReadUseCase,
  type RecipientLimits,
} from "./mark-channel-chat-read.use-case";

const ANYONE: RecipientLimits = {
  allowedRecipients: [],
  recipientRule: "anyone",
};

describe("MarkChannelChatReadUseCase", () => {
  let whatsapp: ReturnType<typeof fakeChannel>;
  let useCase: MarkChannelChatReadUseCase;

  beforeEach(() => {
    const devices = new InMemoryDevicesRepository();
    devices.seed({ id: "qr-1", accountId: "account-1" });
    const conversations = new InMemoryConversationsRepository();
    conversations.addChat({ deviceId: "qr-1", jid: "ana@lid" });
    conversations.addChat({
      deviceId: "qr-1",
      jid: "caio@lid",
      lastInboundAt: null,
    });
    whatsapp = fakeChannel("WHATSAPP");
    useCase = new MarkChannelChatReadUseCase(
      devices,
      conversations,
      new ChannelRegistry([whatsapp]),
    );
  });

  it("reads the chat through its channel, with the token's limits", async () => {
    await expect(
      useCase.execute(
        "account-1",
        "qr-1",
        { chatId: chatIdOf("ana@lid") },
        { allowedRecipients: ["ana@lid"], recipientRule: "known" },
      ),
    ).resolves.toEqual({ read: 1 });
    expect(whatsapp.markRead).toHaveBeenCalledWith(
      "account-1",
      "qr-1",
      "ana@lid",
      ["ana@lid"],
    );
  });

  it("does not find a chat of the device", async () => {
    await expect(
      useCase.execute("account-1", "qr-1", { chatId: "nope" }, ANYONE),
    ).rejects.toMatchObject({ code: ErrorCodes.CHAT_NOT_FOUND });
    expect(whatsapp.markRead).not.toHaveBeenCalled();
  });

  it("does not find a device of another account", async () => {
    await expect(
      useCase.execute("account-2", "qr-1", { key: "ana@lid" }, ANYONE),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });

  it("does not mark as read, for a token that acts only where the person wrote, a chat where nobody did", async () => {
    await expect(
      useCase.execute(
        "account-1",
        "qr-1",
        { key: "caio@lid" },
        { allowedRecipients: [], recipientRule: "known" },
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: ErrorCodes.RECIPIENT_NOT_KNOWN,
    });
    expect(whatsapp.markRead).not.toHaveBeenCalled();
  });
});
