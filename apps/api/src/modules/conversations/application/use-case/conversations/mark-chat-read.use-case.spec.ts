import { MarkChatReadUseCase } from "./mark-chat-read.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("MarkChatReadUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository("a");
  const gateway = new FakeWhatsAppGateway();
  const sut = new MarkChatReadUseCase(devices, conversations, gateway);
  const device = devices.seed({ accountId: "a" });
  conversations.addChat({ deviceId: device.id, jid: "1@lid" });

  beforeEach(() => {
    gateway.calls.length = 0;
  });

  it("returns how many were marked", async () => {
    gateway.unread = 4;
    expect(await sut.execute("a", device.id, "1@lid")).toEqual({ read: 4 });
  });

  it("respects the recipients of a limited token", async () => {
    await expect(
      sut.execute("a", device.id, "1@lid", ["2@lid"]),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    expect(gateway.calls).toEqual([]);
    await expect(
      sut.execute("a", device.id, "1@lid", ["1@lid"]),
    ).resolves.toBeDefined();
  });

  it("is only for an unofficial device", async () => {
    const { id } = devices.seedOfficial({ accountId: "a" });
    await expect(sut.execute("a", id, "1@lid")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_TYPE_MISMATCH,
    });
    expect(gateway.calls).toEqual([]);
  });

  it("sends no receipt for an unknown chat or another account", async () => {
    await expect(sut.execute("a", device.id, "2@lid")).rejects.toMatchObject({
      code: ErrorCodes.CHAT_NOT_FOUND,
    });
    await expect(sut.execute("b", device.id, "1@lid")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(gateway.calls).toEqual([]);
  });
});
