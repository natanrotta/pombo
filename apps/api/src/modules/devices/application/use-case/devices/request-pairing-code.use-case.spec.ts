import { RequestPairingCodeUseCase } from "./request-pairing-code.use-case";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("RequestPairingCodeUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const gateway = new FakeWhatsAppGateway();
  const sut = new RequestPairingCodeUseCase(devices, gateway);

  it("asks for a code for that phone", async () => {
    const device = devices.seed({ accountId: "a" });
    expect(await sut.execute("a", device.id, "5511999990000")).toEqual({
      code: "ABCD-1234",
    });
    expect(gateway.calls).toEqual([
      `requestPairingCode:${device.id}:5511999990000`,
    ]);
  });

  it("never pairs another account's device", async () => {
    const device = devices.seed({ accountId: "a" });
    gateway.calls.length = 0;
    await expect(
      sut.execute("b", device.id, "5511999990000"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect(gateway.calls).toEqual([]);
  });
});
