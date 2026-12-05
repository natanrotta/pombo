import { ErrorCodes } from "@shared/error/error-codes";
import type { MetaToken } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";
import { MetaTokenService } from "./meta-token.service";

const MANAGEMENT = "whatsapp_business_management";
const MESSAGING = "whatsapp_business_messaging";

const makeToken = (overrides: Partial<MetaToken> = {}): MetaToken => ({
  isValid: true,
  appId: "app-1",
  expiresAt: null,
  scopes: [MANAGEMENT, MESSAGING, "public_profile"],
  targets: {},
  ...overrides,
});

function setup(token: MetaToken | Error = makeToken()) {
  const { meta, config, logger } = makeOfficialContext();
  meta.answer("inspectToken", token);
  return { meta, logger, sut: new MetaTokenService(meta, config, logger) };
}

describe("MetaTokenService", () => {
  describe("verify", () => {
    it("says when a good token expires", async () => {
      const expiresAt = new Date("2025-06-01");
      const { sut, meta } = setup(makeToken({ expiresAt }));

      await expect(sut.verify("token", "100")).resolves.toEqual(expiresAt);
      expect(meta.callsTo("inspectToken")).toEqual([["token"]]);
    });

    it("accepts one that never expires", async () => {
      await expect(setup().sut.verify("token", "100")).resolves.toBeNull();
    });

    it.each([
      ["that does not work", { isValid: false }],
      ["of another app", { appId: "app-2" }],
      ["of nobody knows which app", { appId: null }],
    ])("refuses one %s", async (_name, overrides) => {
      await expect(
        setup(makeToken(overrides)).sut.verify("token", "100"),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCodes.OFFICIAL_TOKEN_INVALID,
      });
    });

    it.each([MANAGEMENT, MESSAGING])("needs %s", async (missing) => {
      const scopes = [MANAGEMENT, MESSAGING].filter((one) => one !== missing);
      await expect(
        setup(makeToken({ scopes })).sut.verify("token", "100"),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS,
      });
    });

    it("needs both when Meta lists only others", async () => {
      await expect(
        setup(makeToken({ scopes: ["public_profile"] })).sut.verify("t", "100"),
      ).rejects.toMatchObject({ code: ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS });
    });

    it("leaves the answer to Meta when it lists no permission at all", async () => {
      // An empty list says nothing. Whoever calls then asks Meta for the
      // account itself, and that refuses a token with no access.
      const { sut, logger } = setup(makeToken({ scopes: [] }));
      await expect(sut.verify("token", "100")).resolves.toBeNull();
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it("still keeps to the accounts of a token that lists no permission", async () => {
      const targets = { [MANAGEMENT]: ["101"] };
      await expect(
        setup(makeToken({ scopes: [], targets })).sut.verify("token", "100"),
      ).rejects.toMatchObject({ code: ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS });
    });

    it("logs why it refused, and never the token or the account", async () => {
      const { sut, logger } = setup(makeToken({ scopes: [MANAGEMENT] }));
      await expect(sut.verify("EAAG-secret", "100")).rejects.toMatchObject({
        code: ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS,
      });
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        { why: "no_access", missing: [MESSAGING], outOfReach: [] },
        "official token refused",
      );
      expect(loggedText(logger)).not.toContain("EAAG-secret");
    });

    it.each([
      ["both reach the account", ["100", "101"], ["100"], true],
      ["one reaches only another", ["100"], ["101"], false],
      ["the other does", ["101"], ["100"], false],
      ["one reaches none", ["100"], [], false],
    ])("%s", async (_name, management, messaging, isOk) => {
      const targets = { [MANAGEMENT]: management, [MESSAGING]: messaging };
      const verified = setup(makeToken({ targets })).sut.verify("t", "100");

      if (isOk) await expect(verified).resolves.toBeNull();
      else {
        await expect(verified).rejects.toMatchObject({
          code: ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS,
        });
      }
    });

    it("one scope may be limited, and the other not", async () => {
      const targets = { [MANAGEMENT]: ["100"] };
      await expect(
        setup(makeToken({ targets })).sut.verify("token", "100"),
      ).resolves.toBeNull();
    });

    it("translates an error of Meta", async () => {
      await expect(
        setup(new MetaApiError(190, null)).sut.verify("token", "100"),
      ).rejects.toMatchObject({ code: ErrorCodes.OFFICIAL_TOKEN_INVALID });
    });

    it("takes a token that Meta will not even inspect for one of another app", async () => {
      // Meta's answer to our app asking about a token that is not its own.
      const { sut, logger } = setup(new MetaApiError(100, null));
      await expect(sut.verify("token", "100")).rejects.toMatchObject({
        code: ErrorCodes.OFFICIAL_TOKEN_INVALID,
      });
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        { why: "meta_refused", during: "inspect", metaCode: 100 },
        "official token refused",
      );
    });

    it("logs Meta's finer code of a login it refuses, for whoever investigates", () => {
      const { sut, logger } = setup();
      expect(
        sut.translate(new MetaApiError(100, "secret", 36009), "exchange"),
      ).toMatchObject({ code: ErrorCodes.OFFICIAL_TOKEN_INVALID });
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        {
          why: "meta_refused",
          during: "exchange",
          metaCode: 100,
          metaSubcode: 36009,
        },
        "official token refused",
      );
      expect(loggedText(logger)).not.toContain("secret");
    });

    it("says when Meta does not answer", async () => {
      const error = new MetaUnreachableError(false);
      await expect(setup(error).sut.verify("token", "100")).rejects.toBe(error);
    });
  });

  describe("fromLogin", () => {
    it("exchanges the code of a system user's configuration", async () => {
      const { sut, meta } = setup();
      await expect(sut.fromLogin({ code: "the-code" })).resolves.toBe(
        "long-lived-token-0123456789",
      );
      expect(meta.callsTo("exchangeLogin")).toEqual([["the-code"]]);
      expect(meta.callsTo("extendToken")).toEqual([]);
    });

    it("extends the short token of a person's configuration", async () => {
      const { sut, meta } = setup();
      await expect(sut.fromLogin({ accessToken: "short" })).resolves.toBe(
        "long-lived-token-0123456789",
      );
      expect(meta.callsTo("extendToken")).toEqual([["short"]]);
      expect(meta.callsTo("exchangeLogin")).toEqual([]);
    });

    it.each([{ code: "the-code" }, { accessToken: "short" }])(
      "says the login is not valid when Meta refuses %j",
      async (proof) => {
        const { sut, meta } = setup();
        meta.answer("exchangeLogin", new MetaApiError(100, null));
        meta.answer("extendToken", new MetaApiError(190, null));
        await expect(sut.fromLogin(proof)).rejects.toMatchObject({
          code: ErrorCodes.OFFICIAL_TOKEN_INVALID,
        });
      },
    );
  });

  describe("translate", () => {
    it.each([
      [190, ErrorCodes.OFFICIAL_TOKEN_INVALID],
      [0, ErrorCodes.OFFICIAL_TOKEN_INVALID],
      [200, ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS],
      [10, ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS],
      [100, ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS],
    ])("%i is %s, without what Meta said", (code, expected) => {
      const { sut, logger } = setup();
      const error = sut.translate(
        new MetaApiError(code, "secret"),
        "phone_numbers",
      );
      expect(error).toMatchObject({ statusCode: 400, code: expected });
      expect(error).not.toHaveProperty("metaDetails");
      // The log keeps the question and Meta's code, which tell a wrong id
      // from a missing permission, and not its text.
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        { why: "meta_refused", during: "phone_numbers", metaCode: code },
        "official token refused",
      );
      expect(loggedText(logger)).not.toContain("secret");
    });

    it.each([
      new MetaApiError(130429, null),
      new MetaUnreachableError(true),
      new Error("boom"),
    ])("keeps any other error: %s", (error) => {
      expect(setup().sut.translate(error, "subscribe")).toBe(error);
    });
  });
});
