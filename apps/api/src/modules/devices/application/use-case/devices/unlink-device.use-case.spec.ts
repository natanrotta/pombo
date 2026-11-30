import { UnlinkDeviceUseCase } from "./unlink-device.use-case";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";

describe("UnlinkDeviceUseCase", () => {
  const logger = mockLoggerProvider();
  const devices = new InMemoryDevicesRepository();
  const gateway = new FakeWhatsAppGateway();
  const sut = new UnlinkDeviceUseCase(devices, gateway, logger);

  it("logs out and keeps the device registered", async () => {
    const device = devices.seed({ accountId: "a", status: "CONNECTED" });
    gateway.onCall = () => devices.patch(device.id, { status: "LOGGED_OUT" });

    const result = await sut.execute("a", device.id, "u");

    expect(gateway.calls).toEqual([`logout:${device.id}`]);
    expect(logger.info.mock.calls[0]![0]).toEqual({
      accountId: "a",
      userId: "u",
      deviceId: device.id,
    });
    expect(result).toEqual({ id: device.id, status: "LOGGED_OUT" });
  });

  it("never reaches another account's device", async () => {
    const device = devices.seed({ accountId: "a" });
    gateway.calls.length = 0;

    await expect(sut.execute("b", device.id, "u")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(gateway.calls).toEqual([]);
  });

  it("surfaces a connector failure", async () => {
    const device = devices.seed({ accountId: "a" });
    gateway.failure = new ServiceUnavailableError("down");

    await expect(sut.execute("a", device.id, "u")).rejects.toBe(
      gateway.failure,
    );
  });
});
