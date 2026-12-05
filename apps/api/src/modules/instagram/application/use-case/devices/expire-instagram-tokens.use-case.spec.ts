import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { ExpireInstagramTokensUseCase } from "./expire-instagram-tokens.use-case";

const NOW = new Date("2026-06-01T03:00:00Z");

function setup(config: Partial<AppConfig> = {}) {
  const context = makeInstagramContext(config);
  const sut = new ExpireInstagramTokensUseCase(
    context.accounts,
    context.config,
    context.logger,
  );
  return { ...context, execute: () => sut.execute(NOW) };
}

describe("ExpireInstagramTokensUseCase", () => {
  it("marks each device whose token ended as without access", async () => {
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
    expect(accounts.setStatusInternal.mock.calls).toEqual([
      ["device-1", "CREDENTIALS_INVALID", "auth_invalid"],
      ["device-2", "CREDENTIALS_INVALID", "auth_invalid"],
    ]);
    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      { devices: 2 },
      "instagram tokens expired",
    );
  });

  it("changes nothing when no token ended", async () => {
    const { execute, accounts, logger } = setup();
    accounts.listExpiredTokenDevicesInternal.mockResolvedValue([]);
    await expect(execute()).resolves.toBe(0);
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("does nothing while Instagram is off", async () => {
    const { execute, accounts } = setup({ INSTAGRAM_ENABLED: false });
    await expect(execute()).resolves.toBe(0);
    expect(accounts.listExpiredTokenDevicesInternal).not.toHaveBeenCalled();
  });
});
