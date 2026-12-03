import { MetaTokenService } from "@modules/whatsapp-official/application/service/meta-token.service";
import { MetaApiError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { ListSignupNumbersUseCase } from "./list-signup-numbers.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const { meta, official, logger } = context;
  const sut = new ListSignupNumbersUseCase(
    meta,
    new MetaTokenService(meta, context.config, logger),
    official,
    context.config,
  );
  return { ...context, sut };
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
    const { sut, meta } = setup();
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

    await expect(sut.execute("user-token-0123456789")).resolves.toEqual([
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
      ["user-token-0123456789", "100"],
      ["user-token-0123456789", "101"],
    ]);
  });

  it("has nothing when the token names no account", async () => {
    const { sut, meta } = setup();
    meta.answer("inspectToken", token({}));
    await expect(sut.execute("user-token")).resolves.toEqual([]);
    expect(meta.callsTo("listPhoneNumbers")).toEqual([]);
  });

  it("refuses a token of another app", async () => {
    const { sut, meta } = setup();
    meta.answer("inspectToken", token({}, "other-app"));
    await expect(sut.execute("user-token")).rejects.toMatchObject({
      code: ErrorCodes.OFFICIAL_TOKEN_INVALID,
    });
  });

  it("says the token is not valid when Meta refuses it", async () => {
    const { sut, meta } = setup();
    meta.answer("inspectToken", new MetaApiError(190, null));
    await expect(sut.execute("user-token")).rejects.toMatchObject({
      code: ErrorCodes.OFFICIAL_TOKEN_INVALID,
    });
  });

  it("does nothing while the official API is off", async () => {
    const { sut, meta } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
    await expect(sut.execute("user-token")).rejects.toMatchObject({
      code: ErrorCodes.OFFICIAL_DISABLED,
    });
    expect(meta.calls).toEqual([]);
  });
});
