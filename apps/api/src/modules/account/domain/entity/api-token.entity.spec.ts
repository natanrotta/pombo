import { makeApiToken } from "@modules/account/test/api-token.factory";
import { canUseDevice } from "./api-token.entity";

const token = makeApiToken({
  id: "t1",
  accountId: "a",
  deviceIds: ["d1"],
  allowedRecipients: ["5511999990000"],
  recipientRule: "known",
  allowMediaUrls: true,
});

describe("ApiToken", () => {
  it("toJSON has the settings and the prefix, never a secret or the account", () => {
    expect(token.toJSON()).toEqual({
      id: "t1",
      name: "Agent",
      scopes: ["read"],
      deviceIds: ["d1"],
      allowedRecipients: ["5511999990000"],
      recipientRule: "known",
      allowMediaUrls: true,
      prefix: "pgo_abcd…wxyz",
      createdAt: "2025-01-01T00:00:00.000Z",
      lastUsedAt: null,
    });
  });

  it("access carries every limit of the token", () => {
    expect(token.access).toEqual({
      tokenId: "t1",
      accountId: "a",
      scopes: ["read"],
      deviceIds: ["d1"],
      allowedRecipients: ["5511999990000"],
      recipientRule: "known",
      allowMediaUrls: true,
    });
  });

  it("an empty device list means every device", () => {
    expect(canUseDevice(token.access, "d1")).toBe(true);
    expect(canUseDevice(token.access, "d2")).toBe(false);
    expect(canUseDevice({ ...token.access, deviceIds: [] }, "d2")).toBe(true);
  });
});
