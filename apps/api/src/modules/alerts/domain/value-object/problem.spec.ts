import type { DeviceStatus } from "@pingo/shared-types";
import { makeDevice } from "@modules/devices/test/device.factory";
import {
  connectionState,
  isOutreachPaused,
  isTokenExpiring,
  isPhoneSilent,
  type ProblemKind,
} from "./problem";

const state = (
  status: DeviceStatus,
  statusReason: string | null = null,
  identifier: string | null = "5511999990000",
) => connectionState(makeDevice({ status, statusReason, identifier }).toJSON());

describe("connectionState", () => {
  it.each<[DeviceStatus, string | null, ProblemKind]>([
    ["BANNED", "banned", "banned"],
    ["TEMP_BANNED", "temporary_ban", "temp_banned"],
    ["LOGGED_OUT", "logged_out", "logged_out"],
    ["LOGGED_OUT", "keys_missing", "logged_out"],
    ["REPLACED", "replaced", "replaced"],
    ["CLIENT_OUTDATED", "client_outdated", "client_outdated"],
    ["NEEDS_OPERATOR", "stream_error", "needs_operator"],
    ["CONNECTING", "reconnect_storm", "unstable"],
  ])("%s (%s) is urgent: %s", (status, reason, kind) => {
    expect(state(status, reason)).toEqual({
      state: "problem",
      kind,
      urgent: true,
    });
  });

  it.each<[DeviceStatus, string]>([
    ["CONNECTING", "connection_lost"],
    ["CONNECTING", "connecting"],
    ["CONNECTING", "network_unavailable"],
    ["DISCONNECTED", "connector_stopped"],
    ["DISCONNECTED", "a_new_reason"],
  ])("%s (%s) can pass by itself", (status, reason) => {
    expect(state(status, reason)).toEqual({
      state: "problem",
      kind: "disconnected",
      urgent: false,
    });
  });

  it.each<[DeviceStatus, string | null]>([
    ["DISCONNECTED", "paused"],
    ["DISCONNECTED", "pairing_timeout"],
    ["DISCONNECTED", "network_unavailable"],
    ["DISCONNECTED", "connector_restarted"],
    ["DISCONNECTED", null],
    ["NEEDS_OPERATOR", "passkey_required"],
    ["LOGGED_OUT", "unlinked"],
    ["LOGGED_OUT", null],
  ])("%s (%s) is what somebody wanted", (status, reason) => {
    expect(state(status, reason)).toEqual({ state: "ignored" });
  });

  it("ignores a number that was never paired", () => {
    for (const status of ["LOGGED_OUT", "NEEDS_OPERATOR"] as const) {
      expect(state(status, "stream_error", null)).toEqual({ state: "ignored" });
    }
  });

  it.each(["BANNED", "TEMP_BANNED"] as const)(
    "never ignores %s, even before we know the number",
    (status) => {
      expect(state(status, "x", null)).toMatchObject({ urgent: true });
    },
  );

  it("waits while somebody is pairing", () => {
    expect(state("QR_PENDING", "pairing")).toEqual({ state: "unchanged" });
    expect(state("CONNECTING", "paired")).toEqual({ state: "unchanged" });
  });

  it("is fine when connected", () => {
    expect(state("CONNECTED")).toEqual({ state: "ok" });
  });
});

describe("the early signs", () => {
  const now = Date.parse("2026-01-20T12:00:00Z");
  const at = (days: number) => new Date(now + days * 24 * 60 * 60 * 1000);

  it("the phone is silent after 10 days", () => {
    const silent = (phoneLastSeenAt: Date | null) =>
      isPhoneSilent(makeDevice({ phoneLastSeenAt }).toJSON(), now);
    expect([silent(at(-11)), silent(at(-9)), silent(null)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("a token is expiring 14 days before its end, while Meta still takes it", () => {
    const expiring = (
      tokenExpiresAt: Date | null,
      status: "ACTIVE" | "CREDENTIALS_INVALID" = "ACTIVE",
    ) =>
      isTokenExpiring(
        { status, tokenExpiresAt: tokenExpiresAt?.toISOString() ?? null },
        now,
      );
    expect([
      expiring(at(15)),
      expiring(at(13)),
      expiring(at(-1)),
      expiring(null),
      expiring(at(13), "CREDENTIALS_INVALID"),
    ]).toEqual([false, true, true, false, false]);
  });

  it("first contacts are paused until the pause ends", () => {
    const paused = (outreachPausedUntil: Date | null) =>
      isOutreachPaused(makeDevice({ outreachPausedUntil }).toJSON(), now);
    expect([paused(at(1)), paused(at(-1)), paused(null)]).toEqual([
      true,
      false,
      false,
    ]);
  });
});
