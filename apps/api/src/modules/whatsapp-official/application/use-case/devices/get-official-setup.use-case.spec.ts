import { WEBHOOK_FIELDS } from "@modules/whatsapp-official/domain/value-object/webhook-payload";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { GetOfficialSetupUseCase } from "./get-official-setup.use-case";

const execute = (config: Partial<AppConfig>) =>
  new GetOfficialSetupUseCase(makeOfficialContext(config).config).execute();

describe("GetOfficialSetupUseCase", () => {
  it("says what goes in Meta's console, and never the app secret", () => {
    const setup = execute({});
    expect(setup).toEqual({
      enabled: true,
      callbackUrl: "https://api.test/api/webhooks/whatsapp-official",
      verifyToken: "verify-token",
      fields: WEBHOOK_FIELDS,
    });
    expect(JSON.stringify(setup)).not.toContain("app-secret");
  });

  it("the address may end with a slash", () => {
    expect(execute({ API_PUBLIC_URL: "https://api.test/" }).callbackUrl).toBe(
      "https://api.test/api/webhooks/whatsapp-official",
    );
  });

  it("has no token to give when it is turned off, or without one", () => {
    expect(execute({ WHATSAPP_OFFICIAL_ENABLED: false })).toMatchObject({
      enabled: false,
      verifyToken: "",
    });
    expect(execute({ META_WEBHOOK_VERIFY_TOKEN: undefined }).verifyToken).toBe(
      "",
    );
  });
});
