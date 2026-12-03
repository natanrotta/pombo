import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { INSTAGRAM_WEBHOOK_FIELDS } from "@modules/instagram/domain/value-object/instagram-webhook";
import { makeCredentials } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { CheckInstagramHealthUseCase } from "./check-instagram-health.use-case";

const NOW = new Date("2026-12-20T00:00:00.000Z");

function setup() {
  const context = makeInstagramContext();
  const sut = new CheckInstagramHealthUseCase(
    context.accounts,
    context.graph,
    context.instagram,
  );
  return { ...context, sut };
}

describe("CheckInstagramHealthUseCase", () => {
  it("saves the username, and brings back a device whose token works again", async () => {
    const { sut, accounts } = setup();
    accounts.findCredentialsInternal.mockResolvedValue(
      makeCredentials({ status: "CREDENTIALS_INVALID" }),
    );
    await sut.execute("device-1", NOW);
    expect(accounts.saveHealthInternal).toHaveBeenCalledWith(
      "device-1",
      { username: "cuidda.demo" },
      NOW,
    );
    expect(accounts.recoverInternal).toHaveBeenCalledWith("device-1");
  });

  it("subscribes the device to the fields Pingo reads now, and a refusal changes nothing", async () => {
    const { sut, accounts, graph } = setup();
    await sut.execute("device-1", NOW);
    const credentials = makeCredentials();
    expect(graph.subscribe).toHaveBeenCalledWith(
      {
        instagramId: credentials.instagramId,
        api: credentials.api,
        token: credentials.token,
      },
      INSTAGRAM_WEBHOOK_FIELDS,
    );
    expect(INSTAGRAM_WEBHOOK_FIELDS).toContain("messaging_seen");
    graph.subscribe.mockRejectedValue(new InstagramApiError(10, null, null));
    await expect(sut.execute("device-1", NOW)).resolves.toBeUndefined();
    expect(accounts.saveHealthInternal).toHaveBeenCalledTimes(2);
  });

  it("refreshes a week-old token of graph.instagram.com, and only that one", async () => {
    const { sut, accounts, graph } = setup();
    const old = new Date("2026-12-01T00:00:00.000Z");
    accounts.findCredentialsInternal.mockResolvedValue(
      makeCredentials({ api: "INSTAGRAM", tokenChangedAt: old }),
    );
    await sut.execute("device-1", NOW);
    expect(graph.refreshToken).toHaveBeenCalledWith("ig-token");
    expect(accounts.refreshTokenInternal).toHaveBeenCalledWith(
      "device-1",
      { token: "new-token", expiresAt: null },
      old,
    );

    graph.refreshToken.mockClear();
    accounts.findCredentialsInternal.mockResolvedValue(
      makeCredentials({ api: "FACEBOOK", tokenChangedAt: old }),
    );
    await sut.execute("device-1", NOW);
    expect(graph.refreshToken).not.toHaveBeenCalled();
  });

  it("an answer of Meta is saved, and is never a job to run again", async () => {
    const { sut, accounts, graph } = setup();
    graph.inspect.mockRejectedValue(new InstagramApiError(190, null, null));
    await expect(sut.execute("device-1", NOW)).resolves.toBeUndefined();
    expect(accounts.setStatusInternal).toHaveBeenCalledWith(
      "device-1",
      "CREDENTIALS_INVALID",
      "auth_invalid",
    );
  });

  it("a device deleted meanwhile is nothing to check", async () => {
    const { sut, accounts, graph } = setup();
    accounts.findCredentialsInternal.mockResolvedValue(null);
    await sut.execute("device-1", NOW);
    expect(graph.inspect).not.toHaveBeenCalled();
  });
});
