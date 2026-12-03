import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";
import { ConflictError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { RegisterOfficialDeviceUseCase } from "./register-official-device.use-case";

const dto = {
  name: "Loja",
  token: "EAAG-very-secret-token",
  businessId: "100",
  phoneId: "200",
};

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const { accounts, meta, official, logger } = context;
  const sut = new RegisterOfficialDeviceUseCase(
    accounts,
    meta,
    new MetaTokenService(meta, context.config, logger),
    official,
    logger,
  );
  return { ...context, sut };
}

describe("RegisterOfficialDeviceUseCase", () => {
  it("saves only what Meta confirmed, and then asks for the webhooks", async () => {
    const { sut, accounts, meta } = setup();
    const expiresAt = new Date("2025-06-01");
    meta.answer("inspectToken", {
      isValid: true,
      appId: "app-1",
      expiresAt,
      scopes: ["whatsapp_business_management", "whatsapp_business_messaging"],
      targets: {},
    });
    let callsBeforeSaving: string[] = [];
    accounts.register.mockImplementation(async () => {
      callsBeforeSaving = meta.calls.map(({ method }) => method);
      return "device-1";
    });

    const result = await sut.execute("account-1", "user-1", dto);

    expect(callsBeforeSaving).toEqual(["inspectToken", "listPhoneNumbers"]);
    expect(meta.calls.map(({ method }) => method)).toEqual([
      "inspectToken",
      "listPhoneNumbers",
      "subscribe",
    ]);
    expect(meta.callsTo("listPhoneNumbers")).toEqual([[dto.token, "100"]]);
    expect(meta.callsTo("subscribe")).toEqual([[dto.token, "100"]]);
    expect(accounts.register).toHaveBeenCalledExactlyOnceWith({
      accountId: "account-1",
      name: "Loja",
      webhookSecret: result.webhookSecret,
      wabaId: "100",
      token: dto.token,
      tokenExpiresAt: expiresAt,
      phone: {
        id: "200",
        displayPhoneNumber: "+55 11 99999-0000",
        verifiedName: "Loja",
        qualityRating: "GREEN",
      },
    });
    expect(accounts.delete).not.toHaveBeenCalled();
  });

  it("each device has its own secret, and nothing shows the token", async () => {
    const { sut, logger } = setup();
    const first = await sut.execute("account-1", "user-1", dto);
    const second = await sut.execute("account-1", "user-1", dto);

    expect(first).toEqual({
      id: "device-1",
      webhookSecret: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
    });
    expect(second.webhookSecret).not.toBe(first.webhookSecret);
    expect(logger.info).toHaveBeenCalledWith(
      { accountId: "account-1", userId: "user-1", deviceId: "device-1" },
      expect.any(String),
    );
    for (const secret of [dto.token, first.webhookSecret]) {
      expect(loggedText(logger)).not.toContain(secret);
    }
  });

  it("asks nothing to Meta when it is turned off", async () => {
    const { sut, meta } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { code: ErrorCodes.OFFICIAL_DISABLED },
    );
    expect(meta.calls).toEqual([]);
  });

  it("saves nothing with a bad token", async () => {
    const { sut, meta, accounts } = setup({ META_APP_ID: "another-app" });
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { code: ErrorCodes.OFFICIAL_TOKEN_INVALID },
    );
    expect(meta.calls).toHaveLength(1);
    expect(accounts.register).not.toHaveBeenCalled();
  });

  it.each([
    ["is of another account", "201"],
    ["is of no account", "999"],
  ])("refuses a number that %s", async (_name, phoneId) => {
    const { sut, accounts, meta } = setup();
    await expect(
      sut.execute("account-1", "user-1", { ...dto, phoneId }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCodes.OFFICIAL_PHONE_NOT_FOUND,
    });
    expect(accounts.register).not.toHaveBeenCalled();
    expect(meta.callsTo("subscribe")).toEqual([]);
  });

  describe("a token for which Meta lists no permission", () => {
    const noScopes = {
      isValid: true,
      appId: "app-1",
      expiresAt: null,
      scopes: [],
      targets: {},
    };

    it("registers when Meta itself gives the account", async () => {
      const { sut, meta, accounts } = setup();
      meta.answer("inspectToken", noScopes);
      accounts.register.mockResolvedValue("device-1");

      await expect(
        sut.execute("account-1", "user-1", dto),
      ).resolves.toMatchObject({ id: "device-1" });
      expect(meta.calls.map(({ method }) => method)).toEqual([
        "inspectToken",
        "listPhoneNumbers",
        "subscribe",
      ]);
    });

    it("is refused when Meta does not", async () => {
      const { sut, meta, accounts } = setup();
      meta.answer("inspectToken", noScopes);
      meta.answer("listPhoneNumbers", new MetaApiError(200, null));

      await expect(
        sut.execute("account-1", "user-1", dto),
      ).rejects.toMatchObject({ code: ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS });
      expect(accounts.register).not.toHaveBeenCalled();
    });
  });

  it("says when the token cannot see the numbers", async () => {
    const { sut, meta, accounts } = setup();
    meta.answer("listPhoneNumbers", new MetaApiError(100, "secret"));
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { code: ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS },
    );
    expect(accounts.register).not.toHaveBeenCalled();
  });

  it("does not ask for the webhooks of a number of somebody else", async () => {
    const { sut, meta, accounts } = setup();
    const error = new ConflictError(
      "taken",
      undefined,
      ErrorCodes.OFFICIAL_ALREADY_REGISTERED,
    );
    accounts.register.mockRejectedValue(error);

    await expect(sut.execute("account-1", "user-1", dto)).rejects.toBe(error);
    expect(meta.callsTo("subscribe")).toEqual([]);
    expect(accounts.delete).not.toHaveBeenCalled();
  });

  it("does not keep a device that would never receive anything", async () => {
    const { sut, meta, accounts, logger } = setup();
    meta.answer("subscribe", new MetaApiError(200, null));
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { code: ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS },
    );
    expect(accounts.delete).toHaveBeenCalledExactlyOnceWith(
      "account-1",
      "device-1",
    );
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("does not say that there is none when it could not be undone", async () => {
    const { sut, meta, accounts, logger } = setup();
    meta.answer("subscribe", new MetaApiError(200, null));
    accounts.delete.mockRejectedValue(new Error("no database"));
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toMatchObject(
      { statusCode: 500, code: ErrorCodes.INTERNAL_ERROR },
    );
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it("nor one that nobody knows whether it would", async () => {
    const { sut, meta, accounts } = setup();
    const error = new MetaUnreachableError(true);
    meta.answer("subscribe", error);
    await expect(sut.execute("account-1", "user-1", dto)).rejects.toBe(error);
    expect(accounts.delete).toHaveBeenCalledWith("account-1", "device-1");
  });
});
