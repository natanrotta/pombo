import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { SealedSession } from "@shared/util/sealed-session";
import { fakeContentCipher, InMemoryCacheProvider } from "@test/mocks";
import {
  ListSignupNumbersUseCase,
  OFFICIAL_SIGNUP_SESSION,
} from "./list-signup-numbers.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const { meta, official, logger } = context;
  const cache = new InMemoryCacheProvider();
  const cipher = fakeContentCipher();
  const sut = new ListSignupNumbersUseCase(
    meta,
    new MetaTokenService(meta, context.config, logger),
    official,
    context.config,
    cache,
    cipher,
    logger,
  );
  const sessions = new SealedSession(cache, cipher, OFFICIAL_SIGNUP_SESSION);
  return { ...context, sut, sessions };
}

const token = (targets: Record<string, string[]>, appId = "app-1") => ({
  isValid: true,
  appId,
  expiresAt: null,
  scopes: ["whatsapp_business_management", "whatsapp_business_messaging"],
  targets,
});

describe("ListSignupNumbersUseCase", () => {
  it("lists the numbers of every account the login reaches", async () => {
    const { sut, meta, sessions } = setup();
    meta.answer(
      "inspectToken",
      token({ whatsapp_business_management: ["100", "101"] }),
    );
    meta.answer(
      "listPhoneNumbers",
      [
        {
          id: "200",
          displayPhoneNumber: "+55 11 1",
          verifiedName: "Loja",
          qualityRating: null,
        },
      ],
      [
        {
          id: "201",
          displayPhoneNumber: "+55 11 2",
          verifiedName: null,
          qualityRating: null,
        },
      ],
    );

    const result = await sut.execute("account-1", { code: "the-code" });
    expect(meta.callsTo("exchangeLogin")).toEqual([["the-code"]]);
    expect(result.numbers).toEqual([
      {
        businessId: "100",
        phoneId: "200",
        displayPhoneNumber: "+55 11 1",
        verifiedName: "Loja",
      },
      {
        businessId: "101",
        phoneId: "201",
        displayPhoneNumber: "+55 11 2",
        verifiedName: null,
      },
    ]);
    expect(meta.callsTo("listPhoneNumbers")).toEqual([
      ["long-lived-token-0123456789", "100"],
      ["long-lived-token-0123456789", "101"],
    ]);
    // The token stays in the API, sealed for this account.
    expect(JSON.stringify(result)).not.toContain("long-lived");
    await expect(sessions.read("account-1", result.signupId)).resolves.toBe(
      "long-lived-token-0123456789",
    );
  });

  it("asks Meta for the accounts when the token names none (a system user's)", async () => {
    const { sut, meta } = setup();
    meta.answer("inspectToken", token({}));
    meta.answer("listGrantedAccounts", ["300"]);

    const result = await sut.execute("account-1", { code: "the-code" });
    expect(meta.callsTo("listGrantedAccounts")).toEqual([
      ["long-lived-token-0123456789"],
    ]);
    expect(meta.callsTo("listPhoneNumbers")).toEqual([
      ["long-lived-token-0123456789", "300"],
    ]);
    expect(result.numbers).toHaveLength(1);
  });

  it("extends the token of a person's login, which names its accounts", async () => {
    const { sut, meta, sessions } = setup();
    meta.answer(
      "inspectToken",
      token({ whatsapp_business_management: ["100"] }),
    );
    const result = await sut.execute("account-1", { accessToken: "short" });
    expect(meta.callsTo("extendToken")).toEqual([["short"]]);
    expect(meta.callsTo("exchangeLogin")).toEqual([]);
    expect(result.numbers).toHaveLength(1);
    // What is kept is the long token, never the one the browser had.
    await expect(sessions.read("account-1", result.signupId)).resolves.toBe(
      "long-lived-token-0123456789",
    );
  });

  it("does not ask Meta when the token names the accounts", async () => {
    const { sut, meta } = setup();
    meta.answer(
      "inspectToken",
      token({ whatsapp_business_management: ["100"] }),
    );
    await sut.execute("account-1", { code: "the-code" });
    expect(meta.callsTo("listGrantedAccounts")).toEqual([]);
  });

  it("has nothing when the login shared no account", async () => {
    const { sut, meta, logger } = setup();
    meta.answer("inspectToken", token({}));
    await expect(
      sut.execute("account-1", { code: "the-code" }),
    ).resolves.toMatchObject({ numbers: [] });
    expect(meta.callsTo("listPhoneNumbers")).toEqual([]);
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      {
        why: "no_number",
        granted: [
          "whatsapp_business_management",
          "whatsapp_business_messaging",
        ],
        namedAccounts: 0,
        accounts: 0,
      },
      "official signup found nothing",
    );
  });

  it("says so when the login did not give WhatsApp's permissions", async () => {
    const { sut, meta, logger } = setup();
    meta.answer("inspectToken", {
      ...token({}),
      scopes: ["instagram_basic", "whatsapp_business_management"],
    });
    await expect(
      sut.execute("account-1", { code: "the-code" }),
    ).rejects.toMatchObject({
      code: ErrorCodes.SIGNUP_PERMISSIONS_MISSING,
    });
    expect(meta.callsTo("listGrantedAccounts")).toEqual([]);
    // Which ones it brought and which it lacked, for whoever reads the log.
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      {
        why: "permissions_missing",
        granted: ["instagram_basic", "whatsapp_business_management"],
        missing: ["whatsapp_business_messaging"],
      },
      "official signup refused",
    );
  });

  it("goes on when Meta lists no permission at all", async () => {
    // What a system user's token may look like: the accounts answer instead.
    const { sut, meta } = setup();
    meta.answer("inspectToken", { ...token({}), scopes: [] });
    meta.answer("listGrantedAccounts", ["300"]);
    await expect(
      sut.execute("account-1", { code: "the-code" }),
    ).resolves.toMatchObject({ numbers: [expect.anything()] });
  });

  it("says the login is not valid when Meta refuses the code", async () => {
    const { sut, meta } = setup();
    meta.answer("exchangeLogin", new MetaApiError(100, null));
    await expect(
      sut.execute("account-1", { code: "used-code" }),
    ).rejects.toMatchObject({ code: ErrorCodes.OFFICIAL_TOKEN_INVALID });
    expect(meta.callsTo("inspectToken")).toEqual([]);
  });

  it("refuses a token of another app", async () => {
    const { sut, meta } = setup();
    meta.answer("inspectToken", token({}, "other-app"));
    await expect(
      sut.execute("account-1", { code: "the-code" }),
    ).rejects.toMatchObject({
      code: ErrorCodes.OFFICIAL_TOKEN_INVALID,
    });
  });

  it("says the token is not valid when Meta refuses it", async () => {
    const { sut, meta } = setup();
    meta.answer("inspectToken", new MetaApiError(190, null));
    await expect(
      sut.execute("account-1", { code: "the-code" }),
    ).rejects.toMatchObject({
      code: ErrorCodes.OFFICIAL_TOKEN_INVALID,
    });
  });

  it("does nothing while the official API is off", async () => {
    const { sut, meta } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
    await expect(
      sut.execute("account-1", { code: "the-code" }),
    ).rejects.toMatchObject({
      code: ErrorCodes.OFFICIAL_DISABLED,
    });
    expect(meta.calls).toEqual([]);
  });
});
