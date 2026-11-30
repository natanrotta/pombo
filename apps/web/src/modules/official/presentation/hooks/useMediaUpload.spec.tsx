import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import type { UploadOptions } from "@/modules/official/domain/entities/OfficialMessage";

const { official, handleError } = vi.hoisted(() => ({
  official: { uploadMedia: vi.fn() },
  handleError: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { official } }));
vi.mock("@/core/query/useErrorHandler", () => ({
  useErrorHandler: () => ({ handleError }),
}));

const { useMediaUpload } = await import("./useMediaUpload");

const ALLOWED = ["image"] as const;
const FILE = new File(["x"], "foto ção.png", { type: "image/png" });
const MEDIA = {
  mediaId: "media-1",
  type: "image",
  mimeType: "image/png",
  fileName: FILE.name,
  sizeBytes: 1,
};

function render() {
  const client = new QueryClient();
  const onChange = vi.fn();
  const hook = renderHook(() => useMediaUpload("d1", ALLOWED, onChange), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { ...hook, onChange, client };
}

/** An upload that only ends when the test says so, or when it is cancelled. */
function pendingUpload() {
  const upload = {} as UploadOptions & { finish: (media: unknown) => void };
  official.uploadMedia.mockImplementation(
    (_id: string, _file: File, _type: string, options: UploadOptions) =>
      new Promise((resolve, reject) => {
        Object.assign(upload, options, { finish: resolve });
        options.signal.addEventListener("abort", () =>
          reject(new Error("canceled")),
        );
      }),
  );
  return upload;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("useMediaUpload", () => {
  it("uploads as soon as a file is chosen, and says how much is done", async () => {
    const upload = pendingUpload();
    const { result, onChange, client } = render();
    act(() => result.current.choose(FILE));
    await waitFor(() => expect(upload.finish).toBeDefined());
    expect(result.current.file?.name).toBe(FILE.name);

    act(() => upload.onProgress(0.5));
    expect(result.current.progress).toBe(0.5);
    expect(result.current.media).toBeNull();

    act(() => upload.finish(MEDIA));
    await waitFor(() => expect(result.current.media).toEqual(MEDIA));
    expect(result.current.progress).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(MEDIA);
    // The file is not kept in memory.
    await waitFor(() =>
      expect(client.getMutationCache().getAll()).toHaveLength(0),
    );
  });

  it("cancels an upload, with no error", async () => {
    const upload = pendingUpload();
    const { result, onChange } = render();
    act(() => result.current.choose(FILE));
    await waitFor(() => expect(upload.signal).toBeDefined());

    await act(async () => result.current.clear());

    expect(upload.signal.aborted).toBe(true);
    expect(result.current).toMatchObject({
      file: null,
      progress: null,
      media: null,
      error: null,
    });
    expect(handleError).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("stops when nobody is waiting for it any more", async () => {
    const upload = pendingUpload();
    const { result, unmount } = render();
    act(() => result.current.choose(FILE));
    await waitFor(() => expect(upload.signal).toBeDefined());
    unmount();
    expect(upload.signal.aborted).toBe(true);
  });

  it("says why a file is refused, with no request", () => {
    const { result } = render();
    act(() =>
      result.current.choose(new File(["x"], "a.mp4", { type: "video/mp4" })),
    );
    expect(result.current.error).toBe("Este tipo de arquivo não é aceito.");
    expect(official.uploadMedia).not.toHaveBeenCalled();
  });

  it.each([
    ["with no network", new Error("offline")],
    [
      "refused because there are too many at once",
      new AppError("Muitas requisições", ErrorCodes.TOO_MANY_REQUESTS, 429),
    ],
  ])("an upload %s can be chosen again", async (_name, failure) => {
    official.uploadMedia
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(MEDIA);
    const { result } = render();
    act(() => result.current.choose(FILE));
    await waitFor(() =>
      expect(result.current.error).toContain("não foi enviado"),
    );
    expect(handleError.mock.calls).toEqual([[failure]]);

    act(() => result.current.choose(FILE));
    await waitFor(() => expect(result.current.media).toEqual(MEDIA));
    expect(result.current.error).toBeNull();
  });
});
