import { ErrorCodes } from "@shared/error/error-codes";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeCredentials } from "@modules/whatsapp-official/test/official.factory";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";

describe("OfficialMetaService", () => {
  const credentials = makeCredentials();

  it("finds the credentials in the account", async () => {
    const { official: sut, accounts } = makeOfficialContext();
    await expect(sut.credentials("account-1", "device-1")).resolves.toEqual(
      credentials,
    );
    expect(accounts.findCredentials).toHaveBeenCalledWith(
      "account-1",
      "device-1",
    );
  });

  it("reads nothing when it is turned off", async () => {
    const { official: sut, accounts } = makeOfficialContext({
      WHATSAPP_OFFICIAL_ENABLED: false,
    });
    await expect(
      sut.credentials("account-1", "device-1"),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: ErrorCodes.OFFICIAL_DISABLED,
    });
    expect(accounts.findCredentials).not.toHaveBeenCalled();
  });

  it("does not see another account's device", async () => {
    const { official: sut, accounts } = makeOfficialContext();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(
      sut.credentials("account-2", "device-1"),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
  });

  it("returns what Meta answers, and says nothing about the device", async () => {
    const { official: sut, accounts } = makeOfficialContext();
    const work = vi.fn().mockResolvedValue("answer");

    await expect(sut.call(credentials, work)).resolves.toBe("answer");
    expect(work).toHaveBeenCalledWith("meta-token");
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();
  });

  it("a token that cannot be opened is one that does not work", async () => {
    const { official: sut, accounts } = makeOfficialContext();
    const work = vi.fn();

    await expect(
      sut.call(makeCredentials({ token: null }), work),
    ).rejects.toMatchObject({ reason: "auth_invalid" });
    expect(work).not.toHaveBeenCalled();
    expect(accounts.setStatusInternal).toHaveBeenCalledWith(
      ["device-1", "device-2"],
      "CREDENTIALS_INVALID",
      "auth_invalid",
    );
  });

  it.each([
    [190, "auth_invalid"],
    [0, "auth_invalid"],
    [10, "permission_missing"],
    [200, "permission_missing"],
  ])("%i is about every device with the token", async (code, reason) => {
    const { official: sut, accounts } = makeOfficialContext();
    const error = new MetaApiError(code, null);

    await expect(
      sut.call(credentials, () => Promise.reject(error)),
    ).rejects.toBe(error);
    expect(accounts.listSiblingsInternal).toHaveBeenCalledWith("device-1");
    expect(accounts.setStatusInternal).toHaveBeenCalledExactlyOnceWith(
      ["device-1", "device-2"],
      "CREDENTIALS_INVALID",
      reason,
    );
  });

  it.each([
    [131031, "account_blocked"],
    [131042, "payment_issue"],
    [133010, "phone_not_registered"],
  ])("%i is only about this device", async (code, reason) => {
    const { official: sut, accounts } = makeOfficialContext();
    const error = new MetaApiError(code, null);

    await expect(
      sut.call(credentials, () => Promise.reject(error)),
    ).rejects.toBe(error);
    expect(accounts.setStatusInternal).toHaveBeenCalledExactlyOnceWith(
      ["device-1"],
      "BLOCKED",
      reason,
    );
  });

  it.each([
    ["about the message", new MetaApiError(131026, null)],
    ["temporary", new MetaApiError(130429, null)],
    ["without an answer", new MetaUnreachableError(true)],
    ["ours", new Error("boom")],
  ])("an error %s says nothing about the device", async (_name, error) => {
    const { official: sut, accounts, logger } = makeOfficialContext();

    await expect(
      sut.call(credentials, () => Promise.reject(error)),
    ).rejects.toBe(error);
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it.each([
    [100, "invalid_request"],
    [2593079, "not_applicable"],
    [999999, "unknown_error"],
    [null, "unknown_error"],
  ])("reports %s as our mistake, without Meta's text", async (code, reason) => {
    const { official: sut, accounts, logger } = makeOfficialContext();
    const error = new MetaApiError(code, "to 5511988887777: oi");

    await expect(
      sut.call(credentials, () => Promise.reject(error)),
    ).rejects.toBe(error);
    expect(logger.error).toHaveBeenCalledWith(
      { deviceId: "device-1", reason, metaCode: code },
      expect.any(String),
    );
    expect(loggedText(logger)).not.toContain("5511988887777");
    expect(loggedText(logger)).not.toContain("meta-token");
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();
  });

  it.each([
    ["listSiblingsInternal", 190],
    ["setStatusInternal", 131031],
  ] as const)("keeps Meta's error when %s fails", async (method, code) => {
    const { official: sut, accounts, logger } = makeOfficialContext();
    accounts[method].mockRejectedValue(new TypeError("5511988887777"));
    const error = new MetaApiError(code, null);

    await expect(
      sut.call(credentials, () => Promise.reject(error)),
    ).rejects.toBe(error);
    expect(logger.error).toHaveBeenCalledWith(
      { deviceId: "device-1", error: "TypeError" },
      expect.any(String),
    );
  });
});
