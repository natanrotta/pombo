import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { CheckOfficialHealthUseCase } from "./check-official-health.use-case";
import { RunOfficialHealthCheckUseCase } from "./run-official-health-check.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const devices = new InMemoryDevicesRepository();
  const check = {
    execute: vi
      .fn<CheckOfficialHealthUseCase["execute"]>()
      .mockResolvedValue(true),
  };
  const sut = new RunOfficialHealthCheckUseCase(
    context.official,
    check as unknown as CheckOfficialHealthUseCase,
    devices,
  );
  return { ...context, devices, check, sut };
}

describe("RunOfficialHealthCheckUseCase", () => {
  it("checks the device now and returns it as it then is", async () => {
    const { sut, devices, check } = setup();
    devices.seedOfficial({ id: "device-1", accountId: "account-1" });
    await expect(sut.execute("account-1", "device-1")).resolves.toMatchObject({
      id: "device-1",
      type: "WHATSAPP_OFFICIAL",
    });
    expect(check.execute).toHaveBeenCalledExactlyOnceWith("device-1");
  });

  it("says that Meta did not answer, instead of repeating what was known", async () => {
    const { sut, devices, check } = setup();
    devices.seedOfficial({ id: "device-1", accountId: "account-1" });
    check.execute.mockResolvedValue(false);
    await expect(sut.execute("account-1", "device-1")).rejects.toMatchObject({
      code: ErrorCodes.META_UNAVAILABLE,
    });
  });

  it("returns the device when a refusal of Meta changed its state", async () => {
    const { sut, devices, check } = setup();
    devices.seedOfficial({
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

  it("does nothing while the official API is off", async () => {
    const { sut, check } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
    await expect(sut.execute("account-1", "device-1")).rejects.toMatchObject({
      code: ErrorCodes.OFFICIAL_DISABLED,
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
