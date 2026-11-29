import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@/test/render";
import type { Device } from "@/modules/devices/domain/entities/Device";
import { DeviceAlerts } from "./DeviceAlerts";

/** The text of the alerts, without what the providers add to the page. */
const render = (overrides: Partial<Device>): string => {
  const { container } = renderWithProviders(
    <DeviceAlerts
      device={
        {
          status: "CONNECTED",
          statusReason: null,
          resumeAt: null,
          phoneLastSeenAt: null,
          outreachPausedUntil: null,
          ...overrides,
        } as Device
      }
    />,
  );
  return [...container.querySelectorAll('[data-cy="notice"]')]
    .map((notice) => notice.textContent)
    .join("\n");
};

describe("DeviceAlerts", () => {
  it("has a text for every alert, with its date filled in", () => {
    const soon = new Date(Date.now() + 3_600_000).toISOString();
    const longAgo = new Date(Date.now() - 20 * 86_400_000).toISOString();
    for (const overrides of [
      { status: "LOGGED_OUT" },
      { status: "REPLACED" },
      { status: "TEMP_BANNED", resumeAt: soon },
      { status: "BANNED" },
      { status: "CLIENT_OUTDATED" },
      { status: "NEEDS_OPERATOR" },
      { status: "NEEDS_OPERATOR", statusReason: "passkey_required" },
      { outreachPausedUntil: soon },
      { phoneLastSeenAt: longAgo },
    ] satisfies Partial<Device>[]) {
      const text = render(overrides);
      expect(text).not.toBe("");
      expect(text).not.toMatch(/\{\{|alerts\./);
    }
  });

  it("renders nothing when all is well", () => {
    expect(render({})).toBe("");
  });
});
