import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";

const devices = vi.hoisted(() => ({ connect: vi.fn(), getQr: vi.fn() }));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));

const { QrConnectModal } = await import("./QrConnectModal");

const onClose = vi.fn();
const modal = (isOpen: boolean) => (
  <QrConnectModal isOpen={isOpen} onClose={onClose} deviceId="d1" isPaired />
);

beforeEach(() => {
  vi.resetAllMocks();
  devices.connect.mockResolvedValue({ id: "d1", status: "CONNECTING" });
  devices.getQr.mockResolvedValue({ status: "CONNECTING", qr: null });
});

describe("QrConnectModal", () => {
  it("closes once the device is connected", async () => {
    devices.getQr.mockResolvedValue({ status: "CONNECTED", qr: null });
    renderWithProviders(modal(true));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("does not close because of the last time it connected", async () => {
    devices.getQr.mockResolvedValueOnce({ status: "CONNECTED", qr: null });
    const { rerender } = renderWithProviders(modal(true));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    rerender(modal(false));
    rerender(modal(true));

    await waitFor(() => expect(devices.getQr).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByText("Reconectando com o pareamento salvo..."),
    ).toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a retry does not see why the try before it stopped", async () => {
    devices.getQr.mockResolvedValueOnce({ status: "NEEDS_OPERATOR", qr: null });
    renderWithProviders(modal(true));
    await userEvent.click(
      await screen.findByRole("button", { name: "Tentar de novo" }),
    );

    expect(
      await screen.findByText("Reconectando com o pareamento salvo..."),
    ).toBeInTheDocument();
    expect(devices.connect).toHaveBeenCalledTimes(2);
  });

  it("offers a retry when the status cannot be read", async () => {
    devices.getQr.mockRejectedValue(new Error("offline"));
    renderWithProviders(modal(true));
    expect(
      await screen.findByRole("button", { name: "Tentar de novo" }),
    ).toBeInTheDocument();
  });
});
