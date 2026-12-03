import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { ListSignupInstagramAccountsUseCase } from "./list-signup-instagram-accounts.use-case";

function setup(config: Partial<AppConfig> = {}) {
  const context = makeInstagramContext(config);
  const sut = new ListSignupInstagramAccountsUseCase(
    context.graph,
    context.instagram,
  );
  return { ...context, sut };
}

describe("ListSignupInstagramAccountsUseCase", () => {
  it("lists the accounts linked to the Pages of the login", async () => {
    const { sut, graph } = setup();
    await expect(sut.execute("user-token")).resolves.toEqual([
      {
        instagramId: "17841400000000001",
        username: "cuidda.demo",
        pageName: "Cuidda",
      },
    ]);
    expect(graph.listLoginAccounts).toHaveBeenCalledWith("user-token");
  });

  it("says the token is not valid when Meta refuses it", async () => {
    const { sut, graph } = setup();
    graph.listLoginAccounts.mockRejectedValue(
      new InstagramApiError(190, null, null),
    );
    await expect(sut.execute("user-token")).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_TOKEN_INVALID,
    });
  });

  it("does nothing while Instagram is off", async () => {
    const { sut, graph } = setup({ INSTAGRAM_ENABLED: false });
    await expect(sut.execute("user-token")).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_DISABLED,
    });
    expect(graph.listLoginAccounts).not.toHaveBeenCalled();
  });
});
