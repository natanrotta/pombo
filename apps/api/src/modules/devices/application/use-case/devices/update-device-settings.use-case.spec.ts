import { UpdateDeviceSettingsUseCase } from "./update-device-settings.use-case";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";

describe("UpdateDeviceSettingsUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const logger = mockLoggerProvider();
  const sut = new UpdateDeviceSettingsUseCase(devices, logger);

  it("is only for an unofficial device", async () => {
    const { id } = devices.seedOfficial({ accountId: "a" });
    await expect(
      sut.execute("a", id, { requireApproval: true }, "u"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_TYPE_MISMATCH });
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("saves the setting and returns the device", async () => {
    const device = devices.seed({ accountId: "a" });
    const result = await sut.execute(
      "a",
      device.id,
      { requireApproval: true },
      "u",
    );
    expect(result).toMatchObject({ requireApproval: true });
    expect(logger.info.mock.calls[0]![0]).toEqual({
      accountId: "a",
      userId: "u",
      deviceId: device.id,
      requireApproval: true,
    });
    expect((await devices.findById("a", device.id))?.requireApproval).toBe(
      true,
    );
  });

  it("cannot turn off another account's approval", async () => {
    const device = devices.seed({ accountId: "a", requireApproval: true });
    await expect(
      sut.execute("b", device.id, { requireApproval: false }, "u"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect((await devices.findById("a", device.id))?.requireApproval).toBe(
      true,
    );
  });
});
