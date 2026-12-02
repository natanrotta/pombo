import { makeCredentials } from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { ErrorCodes } from "@shared/error/error-codes";

describe("InstagramApiService", () => {
  it("refuses everything when Instagram is off", async () => {
    const { instagram } = makeInstagramContext({ INSTAGRAM_ENABLED: false });
    await expect(
      instagram.credentials("account-1", "device-1"),
    ).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_DISABLED,
    });
  });

  it("a device of another account does not exist", async () => {
    const { instagram, accounts } = makeInstagramContext();
    accounts.findCredentials.mockResolvedValue(null);
    await expect(
      instagram.credentials("account-2", "device-1"),
    ).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
  });

  it("saves what a refusal says about the device", async () => {
    const { instagram, accounts } = makeInstagramContext();
    const work = vi
      .fn()
      .mockRejectedValue(new InstagramApiError(190, null, null));
    await expect(
      instagram.call(makeCredentials(), work),
    ).rejects.toBeInstanceOf(InstagramApiError);
    expect(accounts.setStatusInternal).toHaveBeenCalledWith(
      "device-1",
      "CREDENTIALS_INVALID",
      "auth_invalid",
    );
  });

  it("a closed window says nothing about the device", async () => {
    const { instagram, accounts } = makeInstagramContext();
    const work = vi
      .fn()
      .mockRejectedValue(new InstagramApiError(10, 2534022, null));
    await expect(instagram.call(makeCredentials(), work)).rejects.toThrow();
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();
  });

  it("a missing permission on one comment or person leaves the account alone", async () => {
    const { instagram, accounts } = makeInstagramContext();
    const work = vi
      .fn()
      .mockRejectedValue(new InstagramApiError(10, null, null));
    await expect(instagram.call(makeCredentials(), work)).rejects.toThrow();
    expect(accounts.setStatusInternal).not.toHaveBeenCalled();

    await expect(
      instagram.call(makeCredentials(), work, { accountWide: true }),
    ).rejects.toThrow();
    expect(accounts.setStatusInternal).toHaveBeenCalledWith(
      "device-1",
      "CREDENTIALS_INVALID",
      "permission_missing",
    );
  });

  it("a blocked device that works again recovers", async () => {
    const { instagram, accounts } = makeInstagramContext();
    const result = await instagram.call(
      makeCredentials({ status: "BLOCKED" }),
      async (access) => access.token,
    );
    expect(result).toBe("ig-token");
    expect(accounts.recoverInternal).toHaveBeenCalledWith("device-1");
  });

  it("a token sealed with another key is the same as none", async () => {
    const { instagram, accounts } = makeInstagramContext();
    const work = vi.fn();
    await expect(
      instagram.call(makeCredentials({ token: null }), work),
    ).rejects.toMatchObject({ reason: "auth_invalid" });
    expect(work).not.toHaveBeenCalled();
    expect(accounts.setStatusInternal).toHaveBeenCalled();
  });

  it("tells who types a token what is wrong with it", () => {
    const { instagram } = makeInstagramContext();
    for (const code of [190, 10, 100]) {
      expect(
        instagram.translateTokenError(new InstagramApiError(code, null, null)),
      ).toMatchObject({
        code: ErrorCodes.INSTAGRAM_TOKEN_INVALID,
      });
    }
    const other = new InstagramApiError(613, null, null);
    expect(instagram.translateTokenError(other)).toBe(other);
  });
});
