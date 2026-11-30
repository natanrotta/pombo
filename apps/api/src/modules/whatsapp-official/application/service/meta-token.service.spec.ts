import { ErrorCodes } from "@shared/error/error-codes";
import type { MetaToken } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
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
  const { meta, config } = makeOfficialContext();
  meta.answer("inspectToken", token);
  return { meta, sut: new MetaTokenService(meta, config) };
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

    it("says when Meta does not answer", async () => {
      const error = new MetaUnreachableError(false);
      await expect(setup(error).sut.verify("token", "100")).rejects.toBe(error);
    });
  });

  describe("translate", () => {
    it.each([
      [190, ErrorCodes.OFFICIAL_TOKEN_INVALID],
      [0, ErrorCodes.OFFICIAL_TOKEN_INVALID],
      [200, ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS],
      [10, ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS],
      [100, ErrorCodes.OFFICIAL_TOKEN_NO_ACCESS],
    ])("%i is %s, without what Meta said", (code, expected) => {
      const error = setup().sut.translate(new MetaApiError(code, "secret"));
      expect(error).toMatchObject({ statusCode: 400, code: expected });
      expect(error).not.toHaveProperty("metaDetails");
    });

    it.each([
      new MetaApiError(130429, null),
      new MetaUnreachableError(true),
      new Error("boom"),
    ])("keeps any other error: %s", (error) => {
      expect(setup().sut.translate(error)).toBe(error);
    });
  });
});
