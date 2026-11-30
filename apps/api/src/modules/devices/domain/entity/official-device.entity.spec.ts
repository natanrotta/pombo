import { makeOfficialDevice } from "@modules/devices/test/device.factory";

describe("OfficialDevice", () => {
  it("exposes what its module needs to find it in Meta", () => {
    const device = makeOfficialDevice({
      officialAccountId: "official-1",
      phoneNumberId: "900",
      status: "BLOCKED",
    });
    expect(device.type).toBe("WHATSAPP_OFFICIAL");
    expect(device.officialAccountId).toBe("official-1");
    expect(device.phoneNumberId).toBe("900");
    expect(device.status).toBe("BLOCKED");
  });

  it("serializes dates, and the missing ones as null", () => {
    const date = new Date("2026-01-01T12:00:00.000Z");
    expect(
      makeOfficialDevice({
        statusChangedAt: date,
        tokenExpiresAt: date,
        firstWebhookAt: null,
      }).toJSON(),
    ).toMatchObject({
      type: "WHATSAPP_OFFICIAL",
      statusChangedAt: "2026-01-01T12:00:00.000Z",
      tokenExpiresAt: "2026-01-01T12:00:00.000Z",
      firstWebhookAt: null,
    });
  });

  it("has the settings of the chats that wait", () => {
    const waiting = { maxChats: 3, maxWaitMinutes: 4, messagesPerChat: 5 };
    const device = makeOfficialDevice({ waiting });
    expect(device.waitingSince).toBeNull();
    expect(device.toJSON()).toMatchObject({ waiting, hasWaitingSecret: false });
  });

  it("gives neither the internal account row nor a webhook secret", () => {
    const json = makeOfficialDevice({
      officialAccountId: "official-1",
      sealedReceiveSecret: "sealed",
      sealedWaitingSecret: "sealed",
    }).toJSON();
    expect(json.hasReceiveSecret).toBe(true);
    expect(json.hasWaitingSecret).toBe(true);
    expect(JSON.stringify(json)).not.toMatch(/official-1|sealed/);
  });
});
