import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { SealedSession } from "@shared/util/sealed-session";
import { fakeContentCipher, InMemoryCacheProvider } from "@test/mocks";
import {
  INSTAGRAM_SIGNUP_SESSION,
  ListSignupInstagramAccountsUseCase,
} from "./list-signup-instagram-accounts.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeInstagramContext(config);
  const cache = new InMemoryCacheProvider();
  const cipher = fakeContentCipher();
  const sut = new ListSignupInstagramAccountsUseCase(
    context.graph,
    context.instagram,
    cache,
    cipher,
    context.logger,
  );
  const sessions = new SealedSession(cache, cipher, INSTAGRAM_SIGNUP_SESSION);
  return { ...context, sut, sessions };
}

describe("ListSignupInstagramAccountsUseCase", () => {
  it("lists the accounts of the Pages of the login, and keeps its token", async () => {
    const { sut, graph, sessions } = setup();
    const result = await sut.execute("account-1", { code: "the-code" });

    expect(result.accounts).toEqual([
      {
        instagramId: "17841400000000001",
        username: "cuidda.demo",
        pageName: "Cuidda",
      },
    ]);
    expect(graph.exchangeLogin).toHaveBeenCalledWith("the-code");
    expect(graph.listLoginAccounts).toHaveBeenCalledWith(
      "long-lived-token-0123456789",
    );
    // The token stays in the API, for this account only.
    expect(JSON.stringify(result)).not.toContain("long-lived");
    await expect(sessions.read("account-1", result.signupId)).resolves.toBe(
      "long-lived-token-0123456789",
    );
    await expect(sessions.read("account-2", result.signupId)).resolves.toBe(
      null,
    );
  });

  it("says so when the login did not give Instagram's permissions", async () => {
    const { sut, graph, logger } = setup();
    graph.loginScopes.mockResolvedValue([
      "whatsapp_business_management",
      "instagram_basic",
    ]);
    await expect(
      sut.execute("account-1", { code: "the-code" }),
    ).rejects.toMatchObject({ code: ErrorCodes.SIGNUP_PERMISSIONS_MISSING });
    expect(graph.listLoginAccounts).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      {
        why: "permissions_missing",
        granted: ["whatsapp_business_management", "instagram_basic"],
        missing: ["instagram_manage_messages"],
      },
      "instagram signup refused",
    );
  });

  it("goes on when Meta lists no permission at all", async () => {
    const { sut, graph } = setup();
    graph.loginScopes.mockResolvedValue([]);
    await expect(
      sut.execute("account-1", { code: "the-code" }),
    ).resolves.toMatchObject({ accounts: [expect.anything()] });
  });

  it("says the login is not valid when Meta refuses the code", async () => {
    const { sut, graph } = setup();
    graph.exchangeLogin.mockRejectedValue(
      new InstagramApiError(190, null, null),
    );
    await expect(
      sut.execute("account-1", { code: "used" }),
    ).rejects.toMatchObject({ code: ErrorCodes.INSTAGRAM_TOKEN_INVALID });
    expect(graph.listLoginAccounts).not.toHaveBeenCalled();
  });

  it("does nothing while Instagram is off", async () => {
    const { sut, graph } = setup({ INSTAGRAM_ENABLED: false });
    await expect(
      sut.execute("account-1", { code: "the-code" }),
    ).rejects.toMatchObject({ code: ErrorCodes.INSTAGRAM_DISABLED });
    expect(graph.exchangeLogin).not.toHaveBeenCalled();
  });
});
