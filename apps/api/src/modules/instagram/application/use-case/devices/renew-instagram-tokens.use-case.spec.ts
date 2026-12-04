import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { makeCredentials } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { RenewInstagramTokensUseCase } from "./renew-instagram-tokens.use-case";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-03-01T03:00:00Z");
const days = (count: number) => new Date(NOW.getTime() + count * DAY_MS);
const CHANGED = days(-52);
const expiring = (deviceId = "device-1") =>
  makeCredentials({
    deviceId,
    tokenChangedAt: CHANGED,
    tokenExpiresAt: days(8),
  });
const REFRESHED = { token: "refreshed-token", expiresAt: days(60) };

function setup(config: Partial<AppConfig> = {}) {
  const context = makeInstagramContext(config);
  const sut = new RenewInstagramTokensUseCase(
    context.accounts,
    context.graph,
    context.config,
    context.logger,
  );
  return { ...context, execute: () => sut.execute(NOW) };
}

describe("RenewInstagramTokensUseCase", () => {
  it("reads only the tokens that end within 10 days, and refreshes them", async () => {
    const { execute, accounts, graph, logger } = setup();
    const credentials = expiring();
    accounts.listExpiringTokensInternal.mockResolvedValue([credentials]);
    graph.refreshToken.mockResolvedValue(REFRESHED);
    accounts.refreshTokenInternal.mockResolvedValue(true);

    await expect(execute()).resolves.toBe(1);

    expect(accounts.listExpiringTokensInternal).toHaveBeenCalledWith(
      NOW,
      days(10),
      expect.any(Number),
    );
    expect(graph.refreshToken).toHaveBeenCalledExactlyOnceWith(
      credentials.token,
    );
    expect(accounts.refreshTokenInternal).toHaveBeenCalledExactlyOnceWith(
      "device-1",
      REFRESHED,
      CHANGED,
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(
      "refreshed-token",
    );
  });

  it("calls Meta for nothing when no token is close to its end", async () => {
    const { execute, graph } = setup();
    await expect(execute()).resolves.toBe(0);
    expect(graph.refreshToken).not.toHaveBeenCalled();
  });

  it.each([
    ["refuses", new InstagramApiError(190, null, null)],
    ["does not answer", new InstagramUnreachableError(true)],
  ])(
    "goes on to the next device when Meta %s, and marks none",
    async (_, error) => {
      const { execute, accounts, graph } = setup();
      accounts.listExpiringTokensInternal.mockResolvedValue([
        expiring("a"),
        expiring("b"),
      ]);
      graph.refreshToken
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce(REFRESHED);
      accounts.refreshTokenInternal.mockResolvedValue(true);

      await expect(execute()).resolves.toBe(1);
      expect(accounts.refreshTokenInternal).toHaveBeenCalledExactlyOnceWith(
        "b",
        REFRESHED,
        CHANGED,
      );
      expect(accounts.setStatusInternal).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["the same end", days(8)],
    ["an earlier end", days(3)],
  ])(
    "keeps the token when the new one has %s: only a new login extends it",
    async (_, expiresAt) => {
      const { execute, accounts, graph } = setup();
      accounts.listExpiringTokensInternal.mockResolvedValue([expiring()]);
      graph.refreshToken.mockResolvedValue({ token: "same", expiresAt });
      await expect(execute()).resolves.toBe(0);
      expect(accounts.refreshTokenInternal).not.toHaveBeenCalled();
    },
  );

  it("saves a new token that never ends", async () => {
    const { execute, accounts, graph } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([expiring()]);
    graph.refreshToken.mockResolvedValue({ token: "forever", expiresAt: null });
    accounts.refreshTokenInternal.mockResolvedValue(true);
    await expect(execute()).resolves.toBe(1);
  });

  it("does not count one that somebody replaced meanwhile", async () => {
    const { execute, accounts, graph } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([expiring()]);
    graph.refreshToken.mockResolvedValue(REFRESHED);
    accounts.refreshTokenInternal.mockResolvedValue(false);
    await expect(execute()).resolves.toBe(0);
  });

  it("skips a token that cannot be opened", async () => {
    const { execute, accounts, graph } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([
      { ...expiring(), token: null },
    ]);
    await expect(execute()).resolves.toBe(0);
    expect(graph.refreshToken).not.toHaveBeenCalled();
  });

  it("does nothing while Instagram is off", async () => {
    const { execute, accounts } = setup({ INSTAGRAM_ENABLED: false });
    await expect(execute()).resolves.toBe(0);
    expect(accounts.listExpiringTokensInternal).not.toHaveBeenCalled();
  });

  it("one device that fails does not keep the others waiting", async () => {
    const { execute, accounts, graph, logger } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([
      expiring("a"),
      expiring("b"),
    ]);
    graph.refreshToken.mockResolvedValue(REFRESHED);
    accounts.refreshTokenInternal
      .mockRejectedValueOnce(new Error("no db"))
      .mockResolvedValue(true);

    await expect(execute()).resolves.toBe(1);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      { deviceId: "a", error: "no db" },
      "instagram token renewal failed",
    );
  });

  it("fails the night when no device could be renewed, to be tried again", async () => {
    const { execute, accounts, graph } = setup();
    accounts.listExpiringTokensInternal.mockResolvedValue([expiring()]);
    graph.refreshToken.mockResolvedValue(REFRESHED);
    accounts.refreshTokenInternal.mockRejectedValue(new Error("no db"));
    await expect(execute()).rejects.toThrow("no token could be renewed");
  });

  it("a failure of ours is not hidden", async () => {
    const { execute, accounts } = setup();
    accounts.listExpiringTokensInternal.mockRejectedValue(new Error("no db"));
    await expect(execute()).rejects.toThrow("no db");
  });
});
