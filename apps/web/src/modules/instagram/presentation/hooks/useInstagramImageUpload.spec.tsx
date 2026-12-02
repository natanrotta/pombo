import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppError } from "@/core/errors/AppError";

const { instagram, handleError } = vi.hoisted(() => ({
  instagram: { uploadImage: vi.fn() },
  handleError: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { instagram } }));
vi.mock("@/core/query/useErrorHandler", () => ({
  useErrorHandler: () => ({ handleError }),
}));

const { useInstagramImageUpload } = await import("./useInstagramImageUpload");

const MEDIA = {
  mediaId: "0b6d6a2e-0000-4000-8000-000000000001.png",
  mimeType: "image/png",
  sizeBytes: 1,
};

function render() {
  const client = new QueryClient();
  return renderHook(() => useInstagramImageUpload("d1"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("useInstagramImageUpload", () => {
  it("uploads a PNG as soon as it is chosen", async () => {
    instagram.uploadImage.mockResolvedValue(MEDIA);
    const { result } = render();
    act(() =>
      result.current.choose(new File(["x"], "foto.png", { type: "image/png" })),
    );
    expect(result.current.file).toEqual({
      name: "foto.png",
      size: 1,
      type: "image",
    });
    await waitFor(() => expect(result.current.media).toEqual(MEDIA));
    expect(result.current.progress).toBeNull();
    expect(instagram.uploadImage.mock.calls[0].slice(0, 3)).toEqual([
      "d1",
      expect.any(File),
      "image/png",
    ]);
  });

  // ── Negative path ──
  it("refuses a type that Instagram does not take, with no request", () => {
    const { result } = render();
    act(() =>
      result.current.choose(
        new File(["x"], "foto.webp", { type: "image/webp" }),
      ),
    );
    expect(result.current.error).toBe("Este tipo de arquivo não é aceito.");
    expect(instagram.uploadImage).not.toHaveBeenCalled();
  });

  it("says that it failed, and lets it be chosen again", async () => {
    instagram.uploadImage.mockRejectedValue(new AppError("no", "X", 500));
    const { result } = render();
    act(() =>
      result.current.choose(new File(["x"], "a.jpg", { type: "image/jpeg" })),
    );
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.file).toBeNull();
    expect(handleError).toHaveBeenCalledTimes(1);
  });

  it("cancels the upload when cleared, with no toast", async () => {
    instagram.uploadImage.mockImplementation(
      (_d: string, _f: File, _t: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(new Error("canceled"))),
        ),
    );
    const { result } = render();
    act(() =>
      result.current.choose(new File(["x"], "a.png", { type: "image/png" })),
    );
    act(() => result.current.clear());
    expect(result.current.file).toBeNull();
    await waitFor(() => expect(handleError).not.toHaveBeenCalled());
  });
});
