import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { makeCredentials } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { UpdateInstagramCredentialsUseCase } from "./update-instagram-credentials.use-case";

function setup() {
  const context = makeInstagramContext();
  const devices = new InMemoryDevicesRepository();
  devices.seedInstagram({ id: "device-1", accountId: "account-1" });
  const sut = new UpdateInstagramCredentialsUseCase(
    context.accounts,
    devices,
    context.graph,
    context.instagram,
    context.logger,
  );
  return { ...context, sut };
}

const LOGIN = "short-lived-login-token";
/** What the login's token becomes (`mockInstagramGraphApi`). */
const TOKEN = "long-lived-token-0123456789";

describe("UpdateInstagramCredentialsUseCase", () => {
  it("exchanges the login, checks the token against the same account, and subscribes again", async () => {
    const { sut, accounts, graph } = setup();
    graph.inspect.mockResolvedValue({
      username: "x",
      expiresAt: null,
    });
    const out = await sut.execute("account-1", "user-1", "device-1", {
      accessToken: LOGIN,
    });
    expect(graph.exchangeLogin).toHaveBeenCalledExactlyOnceWith(LOGIN);
    expect(graph.inspect).toHaveBeenCalledWith(TOKEN, "17841473733036743");
    expect(graph.subscribe).toHaveBeenCalledWith(
      { instagramId: "17841473733036743", token: TOKEN },
      expect.any(Array),
    );
    expect(accounts.updateToken).toHaveBeenCalledWith("account-1", "device-1", {
      token: TOKEN,
      expiresAt: null,
    });
    expect(graph.exchangeLogin.mock.invocationCallOrder[0]).toBeLessThan(
      graph.inspect.mock.invocationCallOrder[0]!,
    );
    expect(out.type).toBe("INSTAGRAM");
  });

  it("saves the date the long-lived token ends", async () => {
    const { sut, accounts, graph } = setup();
    const expiresAt = new Date("2026-05-01");
    graph.inspect.mockResolvedValue({ username: "x", expiresAt });
    await sut.execute("account-1", "user-1", "device-1", {
      accessToken: LOGIN,
    });
    expect(accounts.updateToken).toHaveBeenCalledWith("account-1", "device-1", {
      token: TOKEN,
      expiresAt,
    });
  });

  it("brings back a device whose token had stopped working", async () => {
    const { sut, accounts } = setup();
    accounts.findCredentials.mockResolvedValue(
      makeCredentials({ status: "CREDENTIALS_INVALID" }),
    );
    await sut.execute("account-1", "user-1", "device-1", {
      accessToken: LOGIN,
    });
    expect(accounts.recoverInternal).toHaveBeenCalledWith("device-1");
  });

  it("keeps the old token when Meta refuses the login", async () => {
    const { sut, accounts, graph } = setup();
    graph.exchangeLogin.mockRejectedValue(
      new InstagramApiError(190, null, null),
    );
    await expect(
      sut.execute("account-1", "user-1", "device-1", { accessToken: LOGIN }),
    ).rejects.toMatchObject({ code: ErrorCodes.INSTAGRAM_TOKEN_INVALID });
    expect(graph.inspect).not.toHaveBeenCalled();
    expect(accounts.updateToken).not.toHaveBeenCalled();
    expect(accounts.recoverInternal).not.toHaveBeenCalled();
  });

  it("keeps the old token when the new one is refused", async () => {
    const { sut, accounts, graph } = setup();
    graph.inspect.mockRejectedValue(new InstagramApiError(190, null, null));
    await expect(
      sut.execute("account-1", "user-1", "device-1", { accessToken: LOGIN }),
    ).rejects.toMatchObject({ code: ErrorCodes.INSTAGRAM_TOKEN_INVALID });
    expect(accounts.updateToken).not.toHaveBeenCalled();
  });
});
