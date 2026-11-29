import { DisconnectDeviceUseCase } from "./disconnect-device.use-case";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

describe("DisconnectDeviceUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const gateway = new FakeWhatsAppGateway();
  const sut = new DisconnectDeviceUseCase(devices, gateway);

  it("pauses the session, which keeps the pairing (no logout)", async () => {
    const device = devices.seed({ accountId: "a", status: "CONNECTED" });
    gateway.onCall = () => devices.patch(device.id, { status: "DISCONNECTED" });

    const result = await sut.execute("a", device.id);

    expect(gateway.calls).toEqual([`pause:${device.id}`]);
    expect(result).toEqual({ id: device.id, status: "DISCONNECTED" });
  });

  it("never reaches another account's device", async () => {
    const device = devices.seed({ accountId: "a" });
    gateway.calls.length = 0;

    await expect(sut.execute("b", device.id)).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(gateway.calls).toEqual([]);
  });

  it("surfaces a connector failure", async () => {
    const device = devices.seed({ accountId: "a" });
    gateway.failure = new ServiceUnavailableError("down");

    await expect(sut.execute("a", device.id)).rejects.toBe(gateway.failure);
  });
});
