import {
  InstagramApiError,
  InstagramPageAccessError,
  InstagramPageNotFoundError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import { RegisterInstagramDeviceUseCase } from "./register-instagram-device.use-case";

const DTO = {
  name: "Cuidda",
  instagramId: "17841473733036743",
  token: "ig-token",
};

function setup() {
  const context = makeInstagramContext();
  const sut = new RegisterInstagramDeviceUseCase(
    context.accounts,
    context.graph,
    context.instagram,
    context.logger,
  );
  return { ...context, sut };
}

describe("RegisterInstagramDeviceUseCase", () => {
  it("saves what Meta confirmed, and subscribes the account", async () => {
    const { sut, accounts, graph } = setup();
    const out = await sut.execute("account-1", "user-1", DTO);
    expect(out.id).toBe("device-1");
    expect(out.webhookSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(accounts.register).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: "account-1",
        instagramId: DTO.instagramId,
        username: "cuidda.demo",
        token: "ig-token",
      }),
    );
    expect(graph.subscribe).toHaveBeenCalledWith(
      { instagramId: DTO.instagramId, token: "ig-token" },
      expect.arrayContaining(["messages", "comments", "mentions"]),
    );
  });

  it("refuses a token that Meta does not accept, before saving", async () => {
    const { sut, accounts, graph } = setup();
    graph.inspect.mockRejectedValue(new InstagramApiError(190, null, null));
    await expect(sut.execute("account-1", "user-1", DTO)).rejects.toMatchObject(
      {
        code: ErrorCodes.INSTAGRAM_TOKEN_INVALID,
      },
    );
    expect(accounts.register).not.toHaveBeenCalled();
  });

  it("undoes the device when Meta does not subscribe it", async () => {
    const { sut, accounts, graph } = setup();
    graph.subscribe.mockRejectedValue(new InstagramApiError(10, null, null));
    await expect(sut.execute("account-1", "user-1", DTO)).rejects.toMatchObject(
      {
        code: ErrorCodes.INSTAGRAM_TOKEN_INVALID,
      },
    );
    expect(accounts.delete).toHaveBeenCalledWith("account-1", "device-1");
  });

  it("says why when the login may not subscribe the account's Page", async () => {
    const { sut, accounts, graph } = setup();
    graph.subscribe.mockRejectedValue(new InstagramPageAccessError());
    await expect(sut.execute("account-1", "user-1", DTO)).rejects.toMatchObject(
      {
        code: ErrorCodes.INSTAGRAM_PAGE_PERMISSION_MISSING,
      },
    );
    expect(accounts.delete).toHaveBeenCalledWith("account-1", "device-1");
  });

  it("refuses, and undoes the device, when the login reaches no Page of the account", async () => {
    const { sut, accounts, graph } = setup();
    graph.subscribe.mockRejectedValue(new InstagramPageNotFoundError());
    await expect(sut.execute("account-1", "user-1", DTO)).rejects.toMatchObject(
      {
        statusCode: 400,
        code: ErrorCodes.INSTAGRAM_PAGE_NOT_FOUND,
      },
    );
    expect(accounts.delete).toHaveBeenCalledWith("account-1", "device-1");
  });

  it("does nothing when Instagram is off", async () => {
    const context = makeInstagramContext({ INSTAGRAM_ENABLED: false });
    const sut = new RegisterInstagramDeviceUseCase(
      context.accounts,
      context.graph,
      context.instagram,
      context.logger,
    );
    await expect(sut.execute("account-1", "user-1", DTO)).rejects.toMatchObject(
      {
        code: ErrorCodes.INSTAGRAM_DISABLED,
      },
    );
    expect(context.graph.inspect).not.toHaveBeenCalled();
  });

  it("never logs the token", async () => {
    const { sut, logger } = setup();
    await sut.execute("account-1", "user-1", DTO);
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain("ig-token");
  });
});
