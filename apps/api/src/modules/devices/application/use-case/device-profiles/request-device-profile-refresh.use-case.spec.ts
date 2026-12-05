import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockDeviceProfilesRepository } from "@modules/devices/test/mock-device-profiles.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { RequestDeviceProfileRefreshUseCase } from "./request-device-profile-refresh.use-case";

describe("RequestDeviceProfileRefreshUseCase", () => {
  function setup() {
    const devices = new InMemoryDevicesRepository();
    const profiles = mockDeviceProfilesRepository();
    const sut = new RequestDeviceProfileRefreshUseCase(profiles, devices);
    return { devices, profiles, sut };
  }

  it.each(["seed", "seedOfficial", "seedInstagram"] as const)(
    "saves the request, which the loop takes, and answers with the device (%s)",
    async (seed) => {
      const { devices, profiles, sut } = setup();
      const device = devices[seed]({ accountId: "a" });

      const result = await sut.execute("a", device.id);

      expect(result.id).toBe(device.id);
      expect(profiles.request).toHaveBeenCalledWith(
        "a",
        device.id,
        expect.any(Date),
      );
    },
  );

  it("never touches another account's device", async () => {
    const { profiles, sut } = setup();
    profiles.request.mockResolvedValue(false);
    await expect(sut.execute("a", "foreign")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
  });
});
