import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { InMemoryOutboxRepository } from "@modules/messaging/test/in-memory-outbox.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { StartWhatsAppChatUseCase } from "./start-whatsapp-chat.use-case";

describe("StartWhatsAppChatUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let conversations: InMemoryConversationsRepository;
  let outbox: InMemoryOutboxRepository;
  let gateway: FakeWhatsAppGateway;
  let sut: StartWhatsAppChatUseCase;
  let deviceId: string;

  const start = (phone = "5511988887777", accountId = "a") =>
    sut.execute({ accountId, deviceId, phone });

  beforeEach(() => {
    devices = new InMemoryDevicesRepository();
    conversations = new InMemoryConversationsRepository("a");
    outbox = new InMemoryOutboxRepository();
    gateway = new FakeWhatsAppGateway();
    sut = new StartWhatsAppChatUseCase(devices, conversations, outbox, gateway);
    deviceId = devices.seed({ accountId: "a", status: "CONNECTED" }).id;
    outbox.accountOf.set(deviceId, "a");
  });

  it("opens the chat the number already has, by its JID, without asking WhatsApp", async () => {
    conversations.addChat({
      deviceId,
      jid: "ana@lid",
      phone: "5511988887777",
    });

    await expect(start()).resolves.toEqual({ chatId: "chat-ana@lid" });
    expect(outbox.opened).toEqual([
      { deviceId, jid: "ana@lid", phone: "5511988887777" },
    ]);
    expect(gateway.calls).toEqual([]);
  });

  it("asks a connected session who a new number is", async () => {
    gateway.recipients.set("5511988887777", {
      jid: "551188887777@s.whatsapp.net",
      phone: "551188887777",
    });

    await expect(start()).resolves.toEqual({
      chatId: "chat-551188887777@s.whatsapp.net",
    });
    expect(outbox.opened).toEqual([
      {
        deviceId,
        jid: "551188887777@s.whatsapp.net",
        phone: "551188887777",
      },
    ]);
  });

  it("refuses a number that is not on WhatsApp", async () => {
    await expect(start()).rejects.toMatchObject({
      code: ErrorCodes.NUMBER_NOT_ON_WHATSAPP,
    });
    expect(outbox.opened).toEqual([]);
  });

  it("names it by the phone while the session is offline", async () => {
    deviceId = devices.seed({ accountId: "a", status: "DISCONNECTED" }).id;
    outbox.accountOf.set(deviceId, "a");

    await start();

    expect(outbox.opened).toEqual([
      {
        deviceId,
        jid: "5511988887777@s.whatsapp.net",
        phone: "5511988887777",
      },
    ]);
    expect(gateway.calls).toEqual([]);
  });

  it("never opens a chat on a device of another account", async () => {
    await expect(start("5511988887777", "b")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(outbox.opened).toEqual([]);
  });
});
