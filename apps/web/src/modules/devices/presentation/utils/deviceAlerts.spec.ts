import { describe, expect, it } from "vitest";
import {
  makeInstagramDevice,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import type { WhatsAppDevice } from "@/modules/devices/domain/entities/Device";
import { deviceAlerts, mustWaitToConnect } from "./deviceAlerts";

const NOW = Date.parse("2026-01-20T12:00:00Z");
const daysAgo = (days: number) =>
  new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();

const device = (overrides: Partial<WhatsAppDevice>) =>
  makeWhatsAppDevice({ phoneLastSeenAt: daysAgo(0), ...overrides });

const keys = (overrides: Partial<WhatsAppDevice>) =>
  deviceAlerts(device(overrides), NOW).map((alert) => alert.key);

describe("deviceAlerts", () => {
  it("is silent while everything works, reconnects or is paused", () => {
    for (const status of [
      "CONNECTED",
      "CONNECTING",
      "QR_PENDING",
      "DISCONNECTED",
    ] as const) {
      expect(keys({ status })).toEqual([]);
    }
  });

  it("says when a temporary ban ends", () => {
    const resumeAt = daysAgo(-1);
    expect(
      deviceAlerts(device({ status: "TEMP_BANNED", resumeAt }), NOW),
    ).toEqual([{ key: "TEMP_BANNED", tone: "error", at: resumeAt }]);
  });

  it("tells a passkey request from the other operator cases", () => {
    const status = "NEEDS_OPERATOR";
    expect(keys({ status, statusReason: "passkey_required" })).toEqual([
      "passkey",
    ]);
    expect(keys({ status, statusReason: "stream_error" })).toEqual([status]);
  });

  it("warns about the phone only past the limit, and only when connected", () => {
    expect(keys({ phoneLastSeenAt: daysAgo(9) })).toEqual([]);
    expect(keys({ phoneLastSeenAt: null })).toEqual([]);
    expect(keys({ phoneLastSeenAt: daysAgo(11) })).toEqual(["phoneSilent"]);
    expect(
      keys({ phoneLastSeenAt: daysAgo(30), status: "LOGGED_OUT" }),
    ).toEqual(["LOGGED_OUT"]);
  });

  it("drops an outreach pause that already ended", () => {
    expect(keys({ outreachPausedUntil: daysAgo(-1) })).toEqual([
      "outreachPaused",
    ]);
    expect(keys({ outreachPausedUntil: daysAgo(1) })).toEqual([]);
  });
});

describe("deviceAlerts of an official device", () => {
  const alerts = (
    status: ReturnType<typeof makeOfficialDevice>["status"],
    statusReason: string | null = null,
  ) => deviceAlerts(makeOfficialDevice({ status, statusReason }), NOW);

  it("is silent while it can send", () => {
    expect(alerts("ACTIVE")).toEqual([]);
    expect(alerts("PENDING_WEBHOOK")).toEqual([]);
  });

  it("says that it stopped, and why", () => {
    expect(alerts("BLOCKED", "payment_issue")).toEqual([
      { key: "BLOCKED", tone: "error", at: null, reason: "payment_issue" },
    ]);
    expect(alerts("CREDENTIALS_INVALID")[0]?.key).toBe("CREDENTIALS_INVALID");
  });
});

describe("deviceAlerts of an Instagram account", () => {
  it("has texts of its own, with the reason of Meta", () => {
    const blocked = makeInstagramDevice({
      status: "BLOCKED",
      statusReason: "messages_access_disabled",
    });
    expect(deviceAlerts(blocked, NOW)).toEqual([
      {
        key: "instagramBlocked",
        tone: "error",
        at: null,
        reason: "messages_access_disabled",
      },
    ]);
    expect(
      deviceAlerts(
        makeInstagramDevice({ status: "CREDENTIALS_INVALID" }),
        NOW,
      )[0]?.key,
    ).toBe("instagramCredentials");
    expect(deviceAlerts(makeInstagramDevice(), NOW)).toEqual([]);
  });
});

describe("mustWaitToConnect", () => {
  const waits = (overrides: Partial<WhatsAppDevice>) =>
    mustWaitToConnect(device(overrides), NOW);

  it("only until a temporary ban ends", () => {
    expect(waits({ status: "TEMP_BANNED", resumeAt: daysAgo(-1) })).toBe(true);
    expect(waits({ status: "TEMP_BANNED", resumeAt: daysAgo(1) })).toBe(false);
    expect(waits({ status: "TEMP_BANNED", resumeAt: null })).toBe(false);
    expect(waits({ status: "BANNED", resumeAt: daysAgo(-1) })).toBe(false);
  });
});
