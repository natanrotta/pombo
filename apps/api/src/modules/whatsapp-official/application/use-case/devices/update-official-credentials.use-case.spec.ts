import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeCredentials } from "@modules/whatsapp-official/test/official.factory";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { UpdateOfficialCredentialsUseCase } from "./update-official-credentials.use-case";

const TOKEN = "EAAG-new-secret-token";

function setup() {
  const context = makeOfficialContext();
  const { accounts, meta, official, logger, config } = context;
  const devices = new InMemoryDevicesRepository();
  const sut = new UpdateOfficialCredentialsUseCase(
    accounts,
    devices,
    meta,
    new MetaTokenService(meta, config, logger),
    official,
    logger,
  );
  const execute = () => sut.execute("account-1", "user-1", "device-1", TOKEN);
  return { ...context, devices, execute };
}

describe("UpdateOfficialCredentialsUseCase", () => {
  it("checks the new token and subscribes again before it changes it", async () => {
    const { execute, accounts, meta, devices } = setup();
    // The old one may be unreadable: this is how it is fixed.
    accounts.findCredentials.mockResolvedValue(
      makeCredentials({ token: null, status: "CREDENTIALS_INVALID" }),
    );
    devices.seedOfficial({ id: "device-1", accountId: "account-1" });
    let callsBeforeSaving: string[] = [];
    accounts.updateToken.mockImplementation(async () => {
      callsBeforeSaving = meta.calls.map(({ method }) => method);
    });

    const device = await execute();

    expect(callsBeforeSaving).toEqual(["inspectToken", "subscribe"]);
    expect(meta.callsTo("subscribe")).toEqual([[TOKEN, "100"]]);
    expect(accounts.updateToken).toHaveBeenCalledExactlyOnceWith(
      "account-1",
      "official-account-1",
      TOKEN,
      null,
    );
    expect(device).toMatchObject({ id: "device-1", type: "WHATSAPP_OFFICIAL" });
  });

  it("never shows the token", async () => {
    const { execute, devices, logger } = setup();
    devices.seedOfficial({ id: "device-1", accountId: "account-1" });

    expect(JSON.stringify(await execute())).not.toContain(TOKEN);
    expect(logger.info).toHaveBeenCalledWith(
      { accountId: "account-1", userId: "user-1", deviceId: "device-1" },
      expect.any(String),
    );
    expect(loggedText(logger)).not.toContain(TOKEN);
  });

  it("does not change another account's device", async () => {
    const { execute, accounts, meta } = setup();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(execute()).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(meta.calls).toEqual([]);
    expect(accounts.updateToken).not.toHaveBeenCalled();
  });

  it.each([
    ["inspectToken", 190, ErrorCodes.OFFICIAL_TOKEN_INVALID],
    ["subscribe", 200, ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS],
  ] as const)(
    "keeps the old one when %s is refused, and says nothing about the device",
    async (method, code, expected) => {
      const { execute, accounts, meta } = setup();
      meta.answer(method, new MetaApiError(code, null));
      await expect(execute()).rejects.toMatchObject({ code: expected });
      expect(accounts.updateToken).not.toHaveBeenCalled();
      // It is the new token that does not work, and not the saved one.
      expect(accounts.setStatusInternal).not.toHaveBeenCalled();
    },
  );

  it("says when the device was deleted meanwhile", async () => {
    await expect(setup().execute()).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
  });
});
