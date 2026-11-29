import { ListConnectionLogUseCase } from "./list-connection-log.use-case";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ListConnectionLogUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const sut = new ListConnectionLogUseCase(devices);

  it("returns the changes of that device", async () => {
    const device = devices.seed({ accountId: "a" });
    const entry = {
      id: "1",
      status: "REPLACED" as const,
      reason: "replaced",
      code: 440,
      createdAt: "2025-01-01T00:00:00.000Z",
    };
    devices.connectionLog.push(
      { ...entry, deviceId: device.id },
      { ...entry, deviceId: "another" },
    );
    const result = await sut.execute("a", device.id);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject(entry);
  });

  it("never reads another account's timeline", async () => {
    const device = devices.seed({ accountId: "a" });
    await expect(sut.execute("b", device.id)).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
  });
});
