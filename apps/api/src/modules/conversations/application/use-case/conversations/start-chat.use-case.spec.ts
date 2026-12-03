import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { fakeChannel } from "@modules/conversations/test/fake-channel";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { StartChatUseCase } from "./start-chat.use-case";

describe("StartChatUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let conversations: InMemoryConversationsRepository;
  let whatsapp: ReturnType<typeof fakeChannel>;
  let official: ReturnType<typeof fakeChannel>;
  let useCase: StartChatUseCase;
  const startWhatsApp = vi.fn();
  const startOfficial = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    devices = new InMemoryDevicesRepository();
    devices.seed({ id: "qr-1", accountId: "account-1" });
    devices.seedOfficial({ id: "off-1", accountId: "account-1" });
    devices.seedInstagram({ id: "ig-1", accountId: "account-1" });
    conversations = new InMemoryConversationsRepository();
    conversations.addChat({
      deviceId: "qr-1",
      jid: "5511988887777@s.whatsapp.net",
      phone: "5511988887777",
    });
    conversations.addChat({
      deviceId: "off-1",
      jid: null,
      id: "official-chat",
      type: "WHATSAPP_OFFICIAL",
      phone: "5511988887777",
      windowClosesAt: null,
    });
    whatsapp = { ...fakeChannel("WHATSAPP"), startChat: startWhatsApp };
    official = {
      ...fakeChannel("WHATSAPP_OFFICIAL"),
      startChat: startOfficial,
    };
    startWhatsApp.mockResolvedValue({
      chatId: chatIdOf("5511988887777@s.whatsapp.net"),
    });
    startOfficial.mockResolvedValue({ chatId: "official-chat" });
    useCase = new StartChatUseCase(
      devices,
      conversations,
      new ChannelRegistry([whatsapp, official, fakeChannel("INSTAGRAM")]),
    );
  });

  it("opens the chat of a number on a QR code device, as the inbox lists it", async () => {
    const chat = await useCase.execute("account-1", {
      deviceId: "qr-1",
      phone: "5511988887777",
    });

    expect(startWhatsApp).toHaveBeenCalledWith({
      accountId: "account-1",
      deviceId: "qr-1",
      phone: "5511988887777",
    });
    expect(chat).toMatchObject({
      id: chatIdOf("5511988887777@s.whatsapp.net"),
      deviceId: "qr-1",
      phone: "5511988887777",
    });
  });

  it("opens an official chat, and says that its window is closed", async () => {
    const chat = await useCase.execute("account-1", {
      deviceId: "off-1",
      phone: "5511988887777",
    });

    expect(startOfficial).toHaveBeenCalledOnce();
    expect(chat).toMatchObject({ id: "official-chat", windowClosesAt: null });
  });

  it("refuses Instagram, where a number starts nothing", async () => {
    await expect(
      useCase.execute("account-1", {
        deviceId: "ig-1",
        phone: "5511988887777",
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED });
  });

  it("never opens a chat on a device of another account", async () => {
    await expect(
      useCase.execute("account-2", {
        deviceId: "qr-1",
        phone: "5511988887777",
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect(startWhatsApp).not.toHaveBeenCalled();
  });

  it("is not found when the chat is gone by the time it is read", async () => {
    startWhatsApp.mockResolvedValue({ chatId: "gone" });
    await expect(
      useCase.execute("account-1", {
        deviceId: "qr-1",
        phone: "5511988887777",
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.CHAT_NOT_FOUND });
  });
});
