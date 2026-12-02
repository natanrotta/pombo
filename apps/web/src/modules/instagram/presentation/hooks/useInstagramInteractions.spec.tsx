import { type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { queryKeys } from "@/core/query/queryKeys";
import { makeInteraction } from "@/test/factories";

const { instagram, handleError } = vi.hoisted(() => ({
  instagram: { listInteractions: vi.fn(), reply: vi.fn(), hide: vi.fn() },
  handleError: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { instagram } }));
vi.mock("@/core/query/useErrorHandler", () => ({
  useErrorHandler: () => ({ handleError }),
}));

const { useHideInteraction, useInstagramInteractions, useReplyInteraction } =
  await import("./useInstagramInteractions");

let queryClient: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.resetAllMocks();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

const first = makeInteraction({ id: "a" });
const second = makeInteraction({ id: "b" });

describe("useInstagramInteractions", () => {
  it("asks for the filter, and for the next page with its cursor", async () => {
    instagram.listInteractions
      .mockResolvedValueOnce({ interactions: [first], nextBefore: "cursor-1" })
      .mockResolvedValueOnce({ interactions: [second], nextBefore: null });
    const { result } = renderHook(
      () => useInstagramInteractions("i1", "COMMENT"),
      { wrapper },
    );
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(async () => {
      await result.current.fetchNextPage();
    });

    expect(
      instagram.listInteractions.mock.calls.map(([input]) => input),
    ).toEqual([
      { deviceId: "i1", kind: "COMMENT", limit: 20 },
      { deviceId: "i1", kind: "COMMENT", before: "cursor-1", limit: 20 },
    ]);
    await waitFor(() => expect(result.current.hasNextPage).toBe(false));
    expect(result.current.data?.pages).toHaveLength(2);
  });

  it("leaves out an empty filter", async () => {
    instagram.listInteractions.mockResolvedValue({
      interactions: [],
      nextBefore: null,
    });
    renderHook(() => useInstagramInteractions("", ""), { wrapper });
    await waitFor(() =>
      expect(instagram.listInteractions).toHaveBeenCalledWith(
        { limit: 20 },
        expect.anything(),
      ),
    );
  });
});

const seed = () =>
  queryClient.setQueryData(queryKeys.instagram.interactions("", ""), {
    pages: [{ interactions: [first, second], nextBefore: null }],
    pageParams: [null],
  });
const listed = () =>
  queryClient.getQueryData<{
    pages: {
      interactions: { id: string; isHidden: boolean; replies: unknown[] }[];
    }[];
  }>(queryKeys.instagram.interactions("", ""))?.pages[0].interactions;

describe("useReplyInteraction", () => {
  it("sends the key and writes the answer into the list", async () => {
    seed();
    const answered = makeInteraction({
      id: "b",
      canReplyInPrivate: false,
      replies: [
        {
          id: "r1",
          kind: "PRIVATE",
          text: "Te chamei no direct",
          source: "dashboard",
          status: "SERVER_ACK",
          errorReason: null,
          createdAt: "2026-01-01T12:01:00Z",
        },
      ],
    });
    instagram.reply.mockResolvedValue(answered);
    const { result } = renderHook(() => useReplyInteraction(), { wrapper });
    await act(() =>
      result.current.mutateAsync({
        interaction: second,
        kind: "PRIVATE",
        text: "Te chamei no direct",
        idempotencyKey: "key-1",
      }),
    );

    expect(instagram.reply).toHaveBeenCalledWith(
      second,
      { kind: "PRIVATE", text: "Te chamei no direct" },
      "key-1",
    );
    expect(listed()?.[1]).toEqual(answered);
    expect(listed()?.[0]).toEqual(first);
  });

  // ── Negative path ──
  it("asks again what can be done when a private answer is not possible", async () => {
    seed();
    instagram.reply.mockRejectedValue(
      new AppError(
        "Só uma resposta",
        ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
        409,
      ),
    );
    const { result } = renderHook(() => useReplyInteraction(), { wrapper });
    await act(() =>
      result.current
        .mutateAsync({
          interaction: first,
          kind: "PRIVATE",
          text: "oi",
          idempotencyKey: "k",
        })
        .catch(() => undefined),
    );
    expect(handleError).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryState(queryKeys.instagram.interactions("", ""))
        ?.isInvalidated,
    ).toBe(true);
  });
});

describe("useHideInteraction", () => {
  it("writes the hidden comment into the list", async () => {
    seed();
    instagram.hide.mockResolvedValue({ ...first, isHidden: true });
    const { result } = renderHook(() => useHideInteraction(), { wrapper });
    await act(() =>
      result.current.mutateAsync({ interaction: first, hidden: true }),
    );
    expect(instagram.hide).toHaveBeenCalledWith(first, true);
    expect(listed()?.[0].isHidden).toBe(true);
  });
});
