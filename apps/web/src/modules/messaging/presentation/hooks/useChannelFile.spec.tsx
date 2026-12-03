import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nextProvider } from "react-i18next";
import i18n from "@/shared/i18n";

const messaging = vi.hoisted(() => ({ uploadMedia: vi.fn() }));
vi.mock("@/core/di/repositories", () => ({ repositories: { messaging } }));

const { useChannelFile } = await import("./useChannelFile");

const UPLOADED = { mediaId: "med1", mimeType: "image/png", size: 4 };

function setup(type: "image" | null = null) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </I18nextProvider>
  );
  const onChange = vi.fn();
  const view = renderHook(() => useChannelFile(type, "WHATSAPP", onChange), {
    wrapper,
  });
  return { ...view, onChange };
}

const png = (bytes = 4) =>
  new File([new Uint8Array(bytes)], "foto.png", { type: "image/png" });

beforeEach(() => {
  vi.resetAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:foto");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useChannelFile", () => {
  it("uploads a file as what it is, with its progress, and hands it over once up", async () => {
    let report: ((value: number) => void) | undefined;
    let finish: ((value: typeof UPLOADED) => void) | undefined;
    messaging.uploadMedia.mockImplementation(
      (_file, _mime, { onProgress }) =>
        new Promise((resolve) => {
          report = onProgress;
          finish = resolve;
        }),
    );
    const { result, onChange } = setup();

    act(() => result.current.choose(png()));
    expect(result.current.file).toMatchObject({
      name: "foto.png",
      mimeType: "image/png",
    });
    expect(result.current.src).toBe("blob:foto");
    await waitFor(() => expect(messaging.uploadMedia).toHaveBeenCalled());
    expect(messaging.uploadMedia.mock.calls[0][1]).toBe("image/png");

    act(() => report?.(0.5));
    expect(result.current.progress).toBe(0.5);
    await act(async () => finish?.(UPLOADED));
    await waitFor(() => expect(result.current.media).toEqual(UPLOADED));
    expect(result.current.progress).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(UPLOADED);
  });

  it("says why the channel does not take a file, and uploads nothing", () => {
    const { result } = setup();
    act(() =>
      result.current.choose(
        new File(["x"], "app.exe", { type: "application/x-msdownload" }),
      ),
    );
    expect(result.current.error).toBe(
      "Este canal não envia este tipo de arquivo assim.",
    );
    expect(result.current.file).toBeNull();
    expect(messaging.uploadMedia).not.toHaveBeenCalled();
  });

  it("refuses an empty file", () => {
    const { result } = setup("image");
    act(() => result.current.choose(png(0)));
    expect(result.current.error).toBe("O arquivo está vazio.");
    expect(messaging.uploadMedia).not.toHaveBeenCalled();
  });

  it("cancels the upload when the file is taken away, and ignores its answer", async () => {
    let finish: ((value: typeof UPLOADED) => void) | undefined;
    let signal: AbortSignal | undefined;
    messaging.uploadMedia.mockImplementation(
      (_file, _mime, options) =>
        new Promise((resolve) => {
          signal = options.signal;
          finish = resolve;
        }),
    );
    const { result, onChange } = setup();
    act(() => result.current.choose(png()));
    await waitFor(() => expect(messaging.uploadMedia).toHaveBeenCalled());

    act(() => result.current.clear());
    expect(signal?.aborted).toBe(true);
    expect(result.current.file).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(null);

    await act(async () => finish?.(UPLOADED));
    expect(result.current.media).toBeNull();
  });

  it("says that an upload failed, and drops the file", async () => {
    messaging.uploadMedia.mockRejectedValue(new Error("offline"));
    const { result } = setup();
    act(() => result.current.choose(png()));
    await waitFor(() =>
      expect(result.current.error).toBe("O arquivo não subiu. Tente de novo."),
    );
    expect(result.current.file).toBeNull();
    expect(result.current.src).toBeNull();
  });
});
