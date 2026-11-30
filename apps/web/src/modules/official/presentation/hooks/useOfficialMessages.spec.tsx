import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";

const { official, handleError } = vi.hoisted(() => ({
  official: { getStatus: vi.fn(), send: vi.fn() },
  handleError: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { official } }));
vi.mock("@/core/query/useErrorHandler", () => ({
  useErrorHandler: () => ({ handleError }),
}));

const { useOfficialMessageStatus, useSendOfficialMessage } =
  await import("./useOfficialMessages");

const status = (value: string) => ({ status: value, error: null });
const notFound = (code: string) => new AppError("x", code, 404);
const unavailable = new AppError("x", "UNKNOWN_ERROR", 502);

function render<T>(hook: () => T) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderHook(hook, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  }).result;
}

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useOfficialMessageStatus", () => {
  // Only the interval: TanStack needs its other timers.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  const advance = (ms: number) =>
    act(async () => {
      vi.advanceTimersByTime(ms);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  const follow = () => render(() => useOfficialMessageStatus("m1", true));

  it.each([
    ["the first answer", []],
    ["an answer", [status("PENDING")]],
  ])("goes on, more slowly, after an error on %s", async (_name, answers) => {
    for (const answer of answers) {
      official.getStatus.mockResolvedValueOnce(answer);
    }
    official.getStatus
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValueOnce(status("SERVER_ACK"))
      .mockResolvedValue(status("READ"));
    const result = follow();
    await advance(0);
    for (const _ of answers) await advance(2_000);
    const failedAt = answers.length + 1;
    expect(official.getStatus).toHaveBeenCalledTimes(failedAt);
    expect(result.current.isError).toBe(true);

    await advance(9_000);
    expect(official.getStatus).toHaveBeenCalledTimes(failedAt);
    await advance(1_000);
    expect(result.current.data?.status).toBe("SERVER_ACK");

    await advance(2_000);
    expect(result.current.data?.status).toBe("READ");
    await advance(60_000);
    expect(official.getStatus).toHaveBeenCalledTimes(failedAt + 2);
  });

  it("stops when the message does not exist", async () => {
    official.getStatus.mockRejectedValue(
      notFound(ErrorCodes.MESSAGE_NOT_FOUND),
    );
    follow();
    await advance(0);
    await advance(60_000);
    expect(official.getStatus).toHaveBeenCalledTimes(1);
  });

  it("goes on after a 404 of a proxy", async () => {
    official.getStatus.mockRejectedValue(notFound("UNKNOWN_ERROR"));
    follow();
    await advance(0);
    await advance(10_000);
    expect(official.getStatus).toHaveBeenCalledTimes(2);
  });
});

describe("useSendOfficialMessage", () => {
  it("tries again with the same key and content", async () => {
    official.send
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValueOnce({ messageId: "m1" });
    const result = render(() => useSendOfficialMessage());
    const input = {
      to: { phone: "5511999990000" },
      message: { type: "text" as const, text: "Oi" },
    };
    await act(() =>
      result.current.mutateAsync({
        deviceId: "o1",
        input,
        idempotencyKey: "k1",
      }),
    );
    const request = ["o1", input, "k1"];
    expect(official.send.mock.calls).toEqual([request, request]);
    expect(handleError).not.toHaveBeenCalled();
  });

  it("says why the API refused a file, in its own words", async () => {
    const failure = new AppError(
      "Esta mídia não está mais disponível",
      ErrorCodes.MEDIA_UNAVAILABLE,
      410,
    );
    official.send.mockRejectedValue(failure);
    const result = render(() => useSendOfficialMessage());
    await act(() =>
      result.current
        .mutateAsync({
          deviceId: "o1",
          input: {
            to: { chatId: "c1" },
            message: { type: "image", media: { mediaId: "123" } },
          },
          idempotencyKey: "k1",
        })
        .catch(() => undefined),
    );
    expect(official.send).toHaveBeenCalledTimes(1);
    expect(handleError.mock.calls).toEqual([[failure]]);
  });
});
