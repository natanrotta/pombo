import { makeInstagramDevice } from "@modules/devices/test/device.factory";

describe("InstagramDevice", () => {
  it("shows the account and never anything of the token", () => {
    const json = makeInstagramDevice({
      username: "cuidda.demo",
      instagramId: "17841473733036743",
      tokenExpiresAt: new Date("2027-01-30T00:00:00.000Z"),
    }).toJSON();
    expect(json).toMatchObject({
      type: "INSTAGRAM",
      identifier: "@cuidda.demo",
      instagramId: "17841473733036743",
      api: "FACEBOOK",
      tokenExpiresAt: "2027-01-30T00:00:00.000Z",
    });
    expect(JSON.stringify(json)).not.toMatch(/token_|secret-/i);
    expect(json).not.toHaveProperty("token");
    expect(json).not.toHaveProperty("webhookSecret");
  });
});
