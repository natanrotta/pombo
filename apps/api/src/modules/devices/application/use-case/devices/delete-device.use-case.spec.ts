import { DeleteDeviceUseCase } from "./delete-device.use-case";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";

describe("DeleteDeviceUseCase", () => {
  const logger = mockLoggerProvider();
  let devices: InMemoryDevicesRepository;
  let gateway: FakeWhatsAppGateway;
  let sut: DeleteDeviceUseCase;

  beforeEach(() => {
    devices = new InMemoryDevicesRepository();
    gateway = new FakeWhatsAppGateway();
    sut = new DeleteDeviceUseCase(devices, gateway, logger);
  });

  it("unlinks before it deletes", async () => {
    const device = devices.seed({ accountId: "a" });
    let existedOnLogout = false;
    gateway.onCall = () => {
      existedOnLogout = devices["devices"].has(device.id);
    };

    await sut.execute("a", device.id, "u");

    expect(gateway.calls).toEqual([`logout:${device.id}`]);
    expect(logger.info.mock.calls[0]![0]).toEqual({
      accountId: "a",
      userId: "u",
      deviceId: device.id,
    });
    expect(existedOnLogout).toBe(true);
    expect(await devices.findById("a", device.id)).toBeNull();
  });

  it("keeps the device when the number could not be unlinked", async () => {
    const device = devices.seed({ accountId: "a" });
    gateway.failure = new ServiceUnavailableError("down");

    await expect(sut.execute("a", device.id, "u")).rejects.toBe(
      gateway.failure,
    );
    expect(await devices.findById("a", device.id)).not.toBeNull();
  });

  it("is only for an unofficial device", async () => {
    const { id } = devices.seedOfficial({ accountId: "a" });
    await expect(sut.execute("a", id, "u")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_TYPE_MISMATCH,
    });
    expect(gateway.calls).toEqual([]);
    expect(await devices.findOfficial("a", id)).not.toBeNull();
  });

  it("never reaches another account's device", async () => {
    const device = devices.seed({ accountId: "a" });

    await expect(sut.execute("b", device.id, "u")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(gateway.calls).toEqual([]);
  });
});
