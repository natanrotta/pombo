import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { ExpireOfficialTokensUseCase } from "./expire-official-tokens.use-case";

const NOW = new Date("2026-06-01T03:00:00Z");

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const sut = new ExpireOfficialTokensUseCase(
    context.accounts,
    context.config,
    context.logger,
  );
  return { ...context, execute: () => sut.execute(NOW) };
}

describe("ExpireOfficialTokensUseCase", () => {
  it("marks the devices whose token ended as without access", async () => {
    const { execute, accounts, logger } = setup();
    accounts.listExpiredTokenDevicesInternal.mockResolvedValue([
      "device-1",
      "device-2",
    ]);

    await expect(execute()).resolves.toBe(2);

    expect(accounts.listExpiredTokenDevicesInternal).toHaveBeenCalledWith(
      NOW,
      expect.any(Number),
    );
    expect(accounts.setStatusInternal).toHaveBeenCalledExactlyOnceWith(
      ["device-1", "device-2"],
      "CREDENTIALS_INVALID",
      "auth_invalid",
    );
    // A count only: no id in the log.
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      { devices: 2 },
      "official tokens expired",
    );
  });

  it("changes nothing when no token ended", async () => {
    const { execute, accounts } = setup();
    accounts.listExpiredTokenDevicesInternal.mockResolvedValue([]);
    await expect(execute()).resolves.toBe(0);
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();
  });

  it("does nothing while the official API is off", async () => {
    const { execute, accounts } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
    await expect(execute()).resolves.toBe(0);
    expect(accounts.listExpiredTokenDevicesInternal).not.toHaveBeenCalled();
  });
});
