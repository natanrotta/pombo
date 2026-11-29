import { describe, expect, it } from "vitest";
import type { Device } from "@/modules/devices/domain/entities/Device";
import { deviceAlerts, mustWaitToConnect } from "./deviceAlerts";

const NOW = Date.parse("2026-01-20T12:00:00Z");
const daysAgo = (days: number) =>
  new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();

function device(overrides: Partial<Device>): Device {
  return {
    status: "CONNECTED",
    statusReason: null,
    resumeAt: null,
    phoneLastSeenAt: daysAgo(0),
    outreachPausedUntil: null,
    ...overrides,
  } as Device;
}

const keys = (overrides: Partial<Device>) =>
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

describe("mustWaitToConnect", () => {
  const waits = (overrides: Partial<Device>) =>
    mustWaitToConnect(device(overrides), NOW);

  it("only until a temporary ban ends", () => {
    expect(waits({ status: "TEMP_BANNED", resumeAt: daysAgo(-1) })).toBe(true);
    expect(waits({ status: "TEMP_BANNED", resumeAt: daysAgo(1) })).toBe(false);
    expect(waits({ status: "TEMP_BANNED", resumeAt: null })).toBe(false);
    expect(waits({ status: "BANNED", resumeAt: daysAgo(-1) })).toBe(false);
  });
});
