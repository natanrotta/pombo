import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";

const devices = vi.hoisted(() => ({
  connect: vi.fn(),
  getQr: vi.fn(),
  getById: vi.fn(),
  list: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
// jsdom has no canvas, and the real drawing runs past the fake clock on a slow
// machine. One image per code, so a renewed code is a new image.
vi.mock("qrcode", () => ({
  default: {
    toDataURL: (code: string) =>
      Promise.resolve(`data:image/png;base64,${btoa(code)}`),
  },
}));
const showSuccess = vi.hoisted(() => vi.fn());
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({
    showSuccess,
    showError: vi.fn(),
    showInfo: vi.fn(),
    showWarning: vi.fn(),
  }),
}));

const { WhatsAppPairingPanel } = await import("./WhatsAppPairingPanel");

const onClose = vi.fn();
const QR_ALT = "QR Code para parear o WhatsApp";

const render = () =>
  renderWithProviders(
    <WhatsAppPairingPanel deviceId="d1" isPaired={false} onClose={onClose} />,
  );

/** Lets the clock run `ms` and every promise it releases settle. */
const elapse = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** The connect, the first status and the drawing of the QR, well before the
 *  next poll (3 s). */
const settle = async () => {
  for (let step = 0; step < 5; step += 1) await elapse(100);
};

const qrSource = () =>
  screen.getByRole("img", { name: QR_ALT }).getAttribute("src");

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  devices.connect.mockResolvedValue({ id: "d1", status: "CONNECTING" });
  devices.getById.mockResolvedValue(undefined);
  devices.list.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WhatsAppPairingPanel", () => {
  it("shows the code WhatsApp renews every 20 s", async () => {
    let code = "2@first-code";
    devices.getQr.mockImplementation(async () => ({
      status: "QR_PENDING",
      qr: code,
    }));
    render();
    await settle();
    expect(devices.connect).toHaveBeenCalledWith("d1");
    const first = qrSource();
    expect(first).toMatch(/^data:image\/png/);
    expect(screen.getByText("Renova a cada 20 s")).toBeInTheDocument();

    code = "2@second-code";
    await elapse(20_000);
    await settle();
    expect(qrSource()).not.toBe(first);
  });

  it("stops asking once the device is connected, and closes", async () => {
    devices.getQr
      .mockResolvedValueOnce({ status: "QR_PENDING", qr: "2@code" })
      .mockResolvedValue({ status: "CONNECTED", qr: null });
    render();
    await settle();
    expect(screen.getByRole("img", { name: QR_ALT })).toBeInTheDocument();

    await elapse(20_000);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(showSuccess).toHaveBeenCalledWith("Dispositivo conectado.");
    const calls = devices.getQr.mock.calls.length;

    await elapse(60_000);
    expect(devices.getQr).toHaveBeenCalledTimes(calls);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stops asking once it leaves the screen", async () => {
    devices.getQr.mockResolvedValue({ status: "QR_PENDING", qr: "2@code" });
    const { unmount } = render();
    await elapse(20_000);
    const calls = devices.getQr.mock.calls.length;
    expect(calls).toBeGreaterThan(1);

    unmount();
    await elapse(60_000);
    expect(devices.getQr).toHaveBeenCalledTimes(calls);
  });
});
