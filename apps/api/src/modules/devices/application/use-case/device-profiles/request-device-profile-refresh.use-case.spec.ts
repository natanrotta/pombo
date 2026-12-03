import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockDeviceProfilesRepository } from "@modules/devices/test/mock-device-profiles.repository";
import { DEVICE_PROFILE_REFRESH_QUEUE } from "@modules/devices/domain/value-object/device-profile";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockQueueProvider } from "@test/mocks";
import { RequestDeviceProfileRefreshUseCase } from "./request-device-profile-refresh.use-case";

describe("RequestDeviceProfileRefreshUseCase", () => {
  function setup() {
    const devices = new InMemoryDevicesRepository();
    const profiles = mockDeviceProfilesRepository();
    const queues = mockQueueProvider();
    const sut = new RequestDeviceProfileRefreshUseCase(
      profiles,
      devices,
      queues,
    );
    return { devices, profiles, queues, sut };
  }

  it.each(["seed", "seedOfficial", "seedInstagram"] as const)(
    "saves the request, then tells a worker (%s)",
    async (seed) => {
      const { devices, profiles, queues, sut } = setup();
      const device = devices[seed]({ accountId: "a" });
      const order: string[] = [];
      profiles.request.mockImplementation(async () => {
        order.push("saved");
        return true;
      });
      queues.announce.mockImplementation(async () => {
        order.push("told");
      });

      const result = await sut.execute("a", device.id);

      expect(result.id).toBe(device.id);
      expect(profiles.request).toHaveBeenCalledWith(
        "a",
        device.id,
        expect.any(Date),
      );
      expect(queues.announce).toHaveBeenCalledWith(
        DEVICE_PROFILE_REFRESH_QUEUE,
        { deviceId: device.id },
      );
      expect(order).toEqual(["saved", "told"]);
    },
  );

  it("never touches another account's device", async () => {
    const { profiles, queues, sut } = setup();
    profiles.request.mockResolvedValue(false);
    await expect(sut.execute("a", "foreign")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(queues.announce).not.toHaveBeenCalled();
  });
});
