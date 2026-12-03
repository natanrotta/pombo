import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { CheckInstagramHealthUseCase } from "./check-instagram-health.use-case";
import { RunInstagramHealthCheckUseCase } from "./run-instagram-health-check.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeInstagramContext(config);
  const devices = new InMemoryDevicesRepository();
  const check = {
    execute: vi
      .fn<CheckInstagramHealthUseCase["execute"]>()
      .mockResolvedValue(true),
  };
  const sut = new RunInstagramHealthCheckUseCase(
    context.instagram,
    check as unknown as CheckInstagramHealthUseCase,
    devices,
  );
  return { ...context, devices, check, sut };
}

describe("RunInstagramHealthCheckUseCase", () => {
  it("checks the account now and returns the device as it then is", async () => {
    const { sut, devices, check } = setup();
    devices.seedInstagram({ id: "device-1", accountId: "account-1" });
    await expect(sut.execute("account-1", "device-1")).resolves.toMatchObject({
      id: "device-1",
      type: "INSTAGRAM",
    });
    expect(check.execute).toHaveBeenCalledExactlyOnceWith("device-1");
  });

  it("says that Meta did not answer, instead of repeating what was known", async () => {
    const { sut, devices, check } = setup();
    devices.seedInstagram({ id: "device-1", accountId: "account-1" });
    check.execute.mockResolvedValue(false);
    await expect(sut.execute("account-1", "device-1")).rejects.toMatchObject({
      code: ErrorCodes.META_UNAVAILABLE,
    });
  });

  it("returns the device when a refusal of Meta changed its state", async () => {
    const { sut, devices, check } = setup();
    devices.seedInstagram({
      id: "device-1",
      accountId: "account-1",
      status: "CREDENTIALS_INVALID",
    });
    check.execute.mockResolvedValue(false);
    await expect(sut.execute("account-1", "device-1")).resolves.toMatchObject({
      status: "CREDENTIALS_INVALID",
    });
  });

  it("checks nothing of another account's device", async () => {
    const { sut, accounts, check } = setup();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(sut.execute("account-2", "device-1")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(check.execute).not.toHaveBeenCalled();
  });

  it("does nothing while Instagram is off", async () => {
    const { sut, check } = setup({ INSTAGRAM_ENABLED: false });
    await expect(sut.execute("account-1", "device-1")).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_DISABLED,
    });
    expect(check.execute).not.toHaveBeenCalled();
  });

  it("says when the device was deleted meanwhile", async () => {
    const { sut } = setup();
    await expect(sut.execute("account-1", "device-1")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
  });
});
