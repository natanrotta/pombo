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

describe("UpdateInstagramCredentialsUseCase", () => {
  it("checks the new token against the same account, and subscribes again", async () => {
    const { sut, accounts, graph } = setup();
    graph.inspect.mockResolvedValue({
      api: "INSTAGRAM",
      username: "x",
      expiresAt: null,
    });
    const out = await sut.execute(
      "account-1",
      "user-1",
      "device-1",
      "new-token",
    );
    expect(graph.inspect).toHaveBeenCalledWith(
      "new-token",
      "17841473733036743",
    );
    expect(graph.subscribe).toHaveBeenCalled();
    expect(accounts.updateToken).toHaveBeenCalledWith("account-1", "device-1", {
      token: "new-token",
      api: "INSTAGRAM",
      expiresAt: null,
    });
    expect(out.type).toBe("INSTAGRAM");
  });

  it("brings back a device whose token had stopped working", async () => {
    const { sut, accounts } = setup();
    accounts.findCredentials.mockResolvedValue(
      makeCredentials({ status: "CREDENTIALS_INVALID" }),
    );
    await sut.execute("account-1", "user-1", "device-1", "new-token");
    expect(accounts.recoverInternal).toHaveBeenCalledWith("device-1");
  });

  it("keeps the old token when the new one is refused", async () => {
    const { sut, accounts, graph } = setup();
    graph.inspect.mockRejectedValue(new InstagramApiError(190, null, null));
    await expect(
      sut.execute("account-1", "user-1", "device-1", "bad"),
    ).rejects.toMatchObject({ code: ErrorCodes.INSTAGRAM_TOKEN_INVALID });
    expect(accounts.updateToken).not.toHaveBeenCalled();
  });
});
