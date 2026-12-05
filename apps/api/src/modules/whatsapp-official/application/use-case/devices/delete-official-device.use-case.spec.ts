import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeCredentials } from "@modules/whatsapp-official/test/official.factory";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { mockStorageProvider } from "@test/mocks";
import { InMemoryCacheProvider } from "@test/mocks/in-memory-cache.provider";
import { DeleteOfficialDeviceUseCase } from "./delete-official-device.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const { accounts, meta, official, logger } = context;
  const cache = new InMemoryCacheProvider();
  const storage = mockStorageProvider();
  storage.deletePrefix.mockResolvedValue(0);
  const sut = new DeleteOfficialDeviceUseCase(
    accounts,
    meta,
    official,
    logger,
    cache,
    storage,
  );
  return {
    ...context,
    cache,
    storage,
    execute: () => sut.execute("account-1", "user-1", "device-1"),
  };
}

describe("DeleteOfficialDeviceUseCase", () => {
  it("evicts the cached ref of the device once it is deleted", async () => {
    const { execute, cache } = setup();
    await cache.set(
      "device-ref:device-1",
      JSON.stringify({
        id: "device-1",
        accountId: "account-1",
        type: "WHATSAPP_OFFICIAL",
      }),
    );
    await execute();
    expect(cache.has("device-ref:device-1")).toBe(false);
  });

  it("keeps the subscription while the WABA has another device", async () => {
    const { execute, accounts, meta, logger } = setup();
    await execute();
    expect(accounts.delete).toHaveBeenCalledWith("account-1", "device-1");
    expect(meta.calls).toEqual([]);
    expect(logger.info).toHaveBeenCalledWith(
      { accountId: "account-1", userId: "user-1", deviceId: "device-1" },
      expect.any(String),
    );
  });

  it("ends it with the last one, only after it is deleted", async () => {
    const { execute, accounts, meta } = setup();
    accounts.findAccountByWabaInternal.mockResolvedValue(null);
    accounts.delete.mockImplementation(async () => {
      expect(meta.calls).toEqual([]);
      return true;
    });
    await execute();
    expect(meta.callsTo("unsubscribe")).toEqual([["meta-token", "100"]]);
  });

  it("keeps it for who registered the WABA again meanwhile", async () => {
    const { execute, accounts, meta } = setup();
    accounts.delete.mockResolvedValue(true);
    accounts.findAccountByWabaInternal.mockResolvedValue("official-2");
    await execute();
    expect(meta.calls).toEqual([]);
  });

  it("subscribes again for who registered it during that call", async () => {
    const { execute, accounts, meta } = setup();
    accounts.delete.mockResolvedValue(true);
    accounts.findAccountByWabaInternal
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("official-2");
    accounts.findAccountCredentialsInternal.mockResolvedValue(
      makeCredentials({ token: "their-token" }),
    );
    await execute();
    expect(accounts.findAccountCredentialsInternal).toHaveBeenCalledWith(
      "official-2",
    );
    expect(meta.calls.map(({ method }) => method)).toEqual([
      "unsubscribe",
      "subscribe",
    ]);
    expect(meta.callsTo("subscribe")).toEqual([["their-token", "100"]]);
  });

  it("works with the official API off", async () => {
    const { execute, accounts } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
    await execute();
    expect(accounts.delete).toHaveBeenCalledWith("account-1", "device-1");
  });

  it("does not need a token to delete", async () => {
    const { execute, accounts, meta } = setup();
    accounts.findCredentials.mockResolvedValue(
      makeCredentials({ token: null }),
    );
    accounts.delete.mockResolvedValue(true);
    await execute();
    expect(meta.calls).toEqual([]);
  });

  it.each([
    new MetaApiError(190, "secret details"),
    new MetaUnreachableError(true),
  ])("is deleted even if Meta fails: %s", async (error) => {
    const { execute, accounts, meta, logger } = setup();
    accounts.delete.mockResolvedValue(true);
    accounts.findAccountByWabaInternal.mockResolvedValue(null);
    meta.answer("unsubscribe", error);

    await expect(execute()).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(loggedText(logger)).not.toMatch(/meta-token|secret details/);
  });

  it("does not delete another account's device", async () => {
    const { execute, accounts } = setup();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(execute()).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(accounts.delete).not.toHaveBeenCalled();
  });

  it("stays subscribed, with its files, when it could not be deleted", async () => {
    const { execute, accounts, meta, storage } = setup();
    accounts.delete.mockRejectedValue(new Error("no database"));
    await expect(execute()).rejects.toThrow("no database");
    expect(meta.calls).toEqual([]);
    expect(storage.deletePrefix).not.toHaveBeenCalled();
  });

  it("deletes its files from the storage, after its rows", async () => {
    const { execute, accounts, storage } = setup();
    await execute();
    expect(storage.deletePrefix.mock.calls).toEqual([
      ["media/account-1/device-1/"],
      ["avatars/account-1/device-1/"],
    ]);
    expect(storage.deletePrefix.mock.invocationCallOrder[0]).toBeGreaterThan(
      accounts.delete.mock.invocationCallOrder[0]!,
    );
  });

  it("is deleted even when its files cannot be", async () => {
    const { execute, storage } = setup();
    storage.deletePrefix.mockRejectedValue(new Error("s3 down"));
    await expect(execute()).resolves.toBeUndefined();
  });
});
