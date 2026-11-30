import { GetDeviceQrUseCase } from "./get-device-qr.use-case";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("GetDeviceQrUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const gateway = new FakeWhatsAppGateway();
  const sut = new GetDeviceQrUseCase(devices, gateway);

  beforeEach(() => {
    gateway.calls.length = 0;
    gateway.qr = "qr-data";
  });

  it("returns the code while the device waits for a scan", async () => {
    const device = devices.seed({ accountId: "a", status: "QR_PENDING" });
    expect(await sut.execute("a", device.id)).toEqual({
      status: "QR_PENDING",
      qr: "qr-data",
    });
  });

  it("does not ask for a code in any other status", async () => {
    const device = devices.seed({ accountId: "a", status: "CONNECTED" });
    expect(await sut.execute("a", device.id)).toEqual({
      status: "CONNECTED",
      qr: null,
    });
    expect(gateway.calls).toEqual([]);
  });

  it("never shows the code of another account's device", async () => {
    const device = devices.seed({ accountId: "a", status: "QR_PENDING" });
    await expect(sut.execute("b", device.id)).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(gateway.calls).toEqual([]);
  });
});
