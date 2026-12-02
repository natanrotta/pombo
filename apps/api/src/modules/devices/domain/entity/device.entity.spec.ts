import { DEVICE_STATUSES } from "@pingo/shared-types";
import { makeDevice } from "@modules/devices/test/device.factory";

describe("Device entity", () => {
  it("exposes props via getters", () => {
    const device = makeDevice({
      id: "d-1",
      name: "phone",
      status: "CONNECTED",
      identifier: "5599",
    });
    expect(device.id).toBe("d-1");
    expect(device.name).toBe("phone");
    expect(device.status).toBe("CONNECTED");
    expect(device.identifier).toBe("5599");
  });

  it("isConnected is true only for the CONNECTED status", () => {
    expect(makeDevice({ status: "CONNECTED" }).isConnected).toBe(true);
    for (const status of DEVICE_STATUSES) {
      expect(makeDevice({ status }).isConnected).toBe(status === "CONNECTED");
    }
  });

  it("toJSON never leaks the webhookSecret, exposes the webhook URLs, and ISO-formats dates", () => {
    const device = makeDevice({
      webhookSecret: "top-secret",
      webhooks: {
        onConnect: "https://hook/connect",
        onDisconnect: null,
        onReceive: null,
        onMessageStatus: null,
        onSend: "https://hook/send",
        onAlert: null,
        onWaiting: null,
        onComment: null,
        onMention: null,
      },
      lastConnectedAt: new Date("2025-02-02T00:00:00.000Z"),
    });
    const json = device.toJSON();
    expect(json).not.toHaveProperty("webhookSecret");
    expect(json.webhooks.onConnect).toBe("https://hook/connect");
    expect(json.webhooks.onSend).toBe("https://hook/send");
    expect(json.createdAt).toBe("2025-01-01T00:00:00.000Z");
    expect(json.lastConnectedAt).toBe("2025-02-02T00:00:00.000Z");
  });

  it("toJSON explains the status, with ISO dates or null", () => {
    const at = new Date("2025-02-02T00:00:00.000Z");
    expect(
      makeDevice({
        status: "TEMP_BANNED",
        statusReason: "temporary_ban",
        statusCode: 101,
        statusChangedAt: at,
        resumeAt: at,
      }).toJSON(),
    ).toMatchObject({
      statusReason: "temporary_ban",
      statusCode: 101,
      statusChangedAt: at.toISOString(),
      resumeAt: at.toISOString(),
      phoneLastSeenAt: null,
      outreachPausedUntil: null,
      lastConnectedAt: null,
    });
  });

  it("toJSON says there is a receiver's secret, and never shows it", () => {
    const json = makeDevice({
      sealedReceiveSecret: "v1.sealed",
      sealedWaitingSecret: "v1.sealed",
    }).toJSON();
    expect(json).toMatchObject({
      hasReceiveSecret: true,
      hasWaitingSecret: true,
    });
    expect(JSON.stringify(json)).not.toContain("v1.sealed");
    expect(makeDevice().toJSON()).toMatchObject({
      hasReceiveSecret: false,
      hasWaitingSecret: false,
    });
  });

  it("an outreach pause ends by itself", () => {
    const until = new Date("2025-02-02T12:00:00Z");
    const device = makeDevice({ outreachPausedUntil: until });
    expect(device.isOutreachPaused(new Date(until.getTime() - 1))).toBe(true);
    expect(device.isOutreachPaused(until)).toBe(false);
    expect(makeDevice().isOutreachPaused(until)).toBe(false);
  });
});
