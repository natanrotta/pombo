import { describe, expect, it } from "vitest";
import { makeInstagramDevice, makeOfficialDevice } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type { Device } from "@/modules/devices/domain/entities/Device";
import { DeviceAlerts } from "./DeviceAlerts";

/** The text of the alerts, without what the providers add to the page. */
const render = (overrides: Partial<Device>): string => {
  const { container } = renderWithProviders(
    <DeviceAlerts
      device={
        {
          type: "WHATSAPP",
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

  it("says why an official device stopped", () => {
    const alertOf = (statusReason: string | null) => {
      const { container, unmount } = renderWithProviders(
        <DeviceAlerts
          device={makeOfficialDevice({ status: "BLOCKED", statusReason })}
        />,
      );
      const text = container.querySelector('[data-cy="notice"]')?.textContent;
      unmount();
      return text;
    };
    expect(alertOf("payment_issue")).toContain("forma de pagamento");
    // Neither a reason that is only about a send, nor a new one.
    for (const reason of [null, "unknown_error", "something_new"]) {
      expect(alertOf(reason)).toMatch(
        /^A Meta bloqueou os envios deste númeroResolva/,
      );
    }
  });

  it("speaks of an account, not a number, for Instagram", () => {
    const { container } = renderWithProviders(
      <DeviceAlerts
        device={makeInstagramDevice({
          status: "BLOCKED",
          statusReason: "messages_access_disabled",
        })}
      />,
    );
    const text = container.querySelector('[data-cy="notice"]')?.textContent;
    expect(text).toContain("A Meta bloqueou as mensagens desta conta");
    expect(text).toContain("Permitir acesso às mensagens");
  });
});
