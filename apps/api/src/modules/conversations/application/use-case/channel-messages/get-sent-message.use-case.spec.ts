import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { fakeChannel } from "@modules/conversations/test/fake-channel";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { GetSentMessageUseCase } from "./get-sent-message.use-case";

describe("GetSentMessageUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  devices.seedOfficial({ id: "off-1", accountId: "account-1" });
  const official = fakeChannel("WHATSAPP_OFFICIAL");
  const useCase = new GetSentMessageUseCase(
    devices,
    new ChannelRegistry([official]),
  );

  it("asks the device's channel", async () => {
    official.findSent.mockResolvedValue({ messageId: "m-1", status: "SENT" });
    await expect(
      useCase.execute("account-1", "off-1", "m-1"),
    ).resolves.toMatchObject({ messageId: "m-1", status: "SENT" });
    expect(official.findSent).toHaveBeenCalledWith("account-1", "off-1", "m-1");
  });

  it("does not find a device of another account", async () => {
    await expect(
      useCase.execute("account-2", "off-1", "m-1"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });
});
