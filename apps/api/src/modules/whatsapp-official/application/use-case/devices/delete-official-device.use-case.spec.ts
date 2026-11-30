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
import { DeleteOfficialDeviceUseCase } from "./delete-official-device.use-case";

function setup() {
  const context = makeOfficialContext();
  const { accounts, meta, official, logger } = context;
  const sut = new DeleteOfficialDeviceUseCase(accounts, meta, official, logger);
  return {
    ...context,
    execute: () => sut.execute("account-1", "user-1", "device-1"),
  };
}

describe("DeleteOfficialDeviceUseCase", () => {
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

  it("stays subscribed when it could not be deleted", async () => {
    const { execute, accounts, meta } = setup();
    accounts.delete.mockRejectedValue(new Error("no database"));
    await expect(execute()).rejects.toThrow("no database");
    expect(meta.calls).toEqual([]);
  });
});
