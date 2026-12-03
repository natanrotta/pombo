import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockOfficialOutboxRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { StartOfficialChatUseCase } from "./start-official-chat.use-case";

describe("StartOfficialChatUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let outbox: ReturnType<typeof mockOfficialOutboxRepository>;
  let sut: StartOfficialChatUseCase;

  beforeEach(() => {
    devices = new InMemoryDevicesRepository();
    devices.seedOfficial({ id: "off-1", accountId: "a" });
    devices.seed({ id: "qr-1", accountId: "a" });
    outbox = mockOfficialOutboxRepository();
    outbox.openChat.mockResolvedValue("chat-1");
    sut = new StartOfficialChatUseCase(devices, outbox);
  });

  it("opens the chat of the phone on the official number, asking Meta nothing", async () => {
    await expect(
      sut.execute({
        accountId: "a",
        deviceId: "off-1",
        phone: "5511988887777",
      }),
    ).resolves.toEqual({ chatId: "chat-1" });
    expect(outbox.openChat).toHaveBeenCalledWith({
      accountId: "a",
      deviceId: "off-1",
      phone: "5511988887777",
    });
  });

  it("is not found on a device of another account", async () => {
    await expect(
      sut.execute({
        accountId: "b",
        deviceId: "off-1",
        phone: "5511988887777",
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect(outbox.openChat).not.toHaveBeenCalled();
  });

  it("refuses a device that is not official", async () => {
    await expect(
      sut.execute({ accountId: "a", deviceId: "qr-1", phone: "5511988887777" }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_TYPE_MISMATCH });
    expect(outbox.openChat).not.toHaveBeenCalled();
  });
});
