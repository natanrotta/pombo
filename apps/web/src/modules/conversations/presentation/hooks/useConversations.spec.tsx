import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fakeLiveEvents } from "@/test/liveEvents";

const conversations = vi.hoisted(() => ({
  findInboxChats: vi.fn(),
  getSummary: vi.fn(),
  listMessages: vi.fn(),
  markRead: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({
  repositories: { conversations },
}));
vi.mock("@/core/query/useErrorHandler", () => ({
  useErrorHandler: () => ({ handleError: vi.fn() }),
}));

const {
  useChatMessages,
  useInboxSummary,
  useMarkChatRead,
  usePrefetchChatMessages,
  useRefreshChatMessages,
} = await import("./useConversations");

function wrapper(live = fakeLiveEvents()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <live.Provider>{children}</live.Provider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useInboxSummary", () => {
  const summary = (unreadChats: number) => ({
    unreadChats,
    serverTime: "2026-01-01T12:00:00.000Z",
  });

  // Retargeted on purpose (E22): the dot was polled every 10 s; the live
  // stream now says when to ask again.
  it("says whether any chat is unread, and asks again when the stream says so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const live = fakeLiveEvents();
      conversations.getSummary
        .mockResolvedValueOnce(summary(0))
        .mockResolvedValue(summary(3));
      const { result } = renderHook(() => useInboxSummary(), {
        wrapper: wrapper(live),
      });
      await waitFor(() => expect(result.current.data).toBe(false));
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(conversations.getSummary).toHaveBeenCalledTimes(1);

      // A burst is one read.
      live.emit({ type: "message.created", chatId: "c1" });
      live.emit({ type: "message.updated", chatId: "c1" });
      live.emit({ type: "chat.updated", chatId: "c1" });
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      await waitFor(() => expect(result.current.data).toBe(true));
      expect(conversations.getSummary).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["the stream came back", "resync"],
    ["the stream dropped (the request renews the session)", "down"],
  ] as const)("asks again when %s", async (_name, what) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const live = fakeLiveEvents();
      conversations.getSummary.mockResolvedValue(summary(0));
      const { result } = renderHook(() => useInboxSummary(), {
        wrapper: wrapper(live),
      });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      live[what]();
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      await waitFor(() =>
        expect(conversations.getSummary).toHaveBeenCalledTimes(2),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores what does not change the dot", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const live = fakeLiveEvents();
      conversations.getSummary.mockResolvedValue(summary(0));
      const { result } = renderHook(() => useInboxSummary(), {
        wrapper: wrapper(live),
      });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      live.emit({ type: "media.updated", chatId: "c1", messageId: "m1" });
      live.emit({ type: "message.reaction", chatId: "c1", messageId: "m1" });
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(conversations.getSummary).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks again once a chat is marked as read", async () => {
    conversations.getSummary
      .mockResolvedValueOnce(summary(1))
      .mockResolvedValue(summary(0));
    conversations.markRead.mockResolvedValue({ read: 1 });
    const { result } = renderHook(
      () => ({ summary: useInboxSummary(), markRead: useMarkChatRead() }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.summary.data).toBe(true));
    await act(() =>
      result.current.markRead.mutateAsync({
        id: "c1",
        deviceId: "d1",
        type: "WHATSAPP_OFFICIAL",
        jid: "c1",
      }),
    );
    await waitFor(() => expect(result.current.summary.data).toBe(false));
  });
});

describe("useChatMessages", () => {
  const message = (id: string, minute: number) => ({
    id,
    sentAt: new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString(),
  });

  const clock = {
    windowClosesAt: null,
    serverTime: "2026-01-01T12:00:00.000Z",
  };

  it("stops asking while it is paused, and knows the clock of the server", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const now = Date.now();
    conversations.listMessages.mockImplementation(() =>
      Promise.resolve({
        messages: [message("1", 1)],
        nextBefore: null,
        windowClosesAt: "2026-01-02T12:00:00.000Z",
        // One hour ahead of this computer.
        serverTime: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    );
    const { result, rerender } = renderHook(
      ({ isPaused }) => useChatMessages("d1", "c1", isPaused),
      { wrapper: wrapper(), initialProps: { isPaused: true } },
    );
    await waitFor(() => expect(result.current.messages).toHaveLength(1));
    expect(result.current.windowClosesAt).toBe("2026-01-02T12:00:00.000Z");
    expect(result.current.clockOffset).toBeGreaterThan(3_590_000);
    expect(result.current.clockOffset).toBeLessThan(3_610_000);
    expect(result.current.updatedAt).toBeGreaterThanOrEqual(now);

    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(conversations.listMessages).toHaveBeenCalledTimes(1);
    rerender({ isPaused: false });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(conversations.listMessages).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it.each([
    ["stops for good", ErrorCodes.CHAT_NOT_FOUND, true, 2],
    ["keeps trying after a 404 of a proxy", "UNKNOWN_ERROR", false, 4],
  ])("%s", async (_name, code, isGone, calls) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      conversations.listMessages
        .mockResolvedValueOnce({
          messages: [message("1", 1)],
          nextBefore: null,
          ...clock,
        })
        .mockRejectedValue(new AppError("x", code, 404));
      const { result } = renderHook(() => useChatMessages("d1", "c1"), {
        wrapper: wrapper(),
      });
      await waitFor(() => expect(result.current.messages).toHaveLength(1));
      for (let poll = 0; poll < 3; poll += 1) {
        await act(() => vi.advanceTimersByTimeAsync(4_100));
      }
      expect(result.current.isGone).toBe(isGone);
      expect(conversations.listMessages).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("loads older pages once, and a poll asks only for the newest one", async () => {
    conversations.listMessages
      .mockResolvedValueOnce({
        messages: [message("3", 3), message("2", 2)],
        nextBefore: "pos2",
        ...clock,
      })
      .mockResolvedValueOnce({
        messages: [message("1", 1)],
        nextBefore: null,
        ...clock,
      })
      .mockResolvedValueOnce({
        messages: [message("4", 4), message("3", 3)],
        nextBefore: "pos3",
        ...clock,
      });
    const { result } = renderHook(
      () => ({
        chat: useChatMessages("d1", "c1"),
        refresh: useRefreshChatMessages("c1"),
      }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.chat.hasOlder).toBe(true));
    expect(conversations.listMessages).toHaveBeenCalledTimes(1);

    act(() => result.current.chat.loadOlder());
    await waitFor(() => expect(result.current.chat.hasOlder).toBe(false));
    await act(() => result.current.refresh());

    await waitFor(() =>
      expect(result.current.chat.messages.map(({ id }) => id)).toEqual([
        "1",
        "2",
        "3",
        "4",
      ]),
    );
    expect(
      conversations.listMessages.mock.calls.map((call) => call[2] as unknown),
    ).toEqual([null, "pos2", null]);
  });

  it("is warmed by a prefetch, so it opens with its messages", async () => {
    conversations.listMessages.mockResolvedValue({
      messages: [message("1", 1)],
      nextBefore: null,
      ...clock,
    });
    const shared = wrapper();
    const warm = renderHook(() => usePrefetchChatMessages(), {
      wrapper: shared,
    });
    act(() => warm.result.current({ id: "c1", deviceId: "d1" }));
    await waitFor(() =>
      expect(conversations.listMessages).toHaveBeenCalledWith(
        "d1",
        "c1",
        null,
        expect.any(AbortSignal),
      ),
    );
    await act(() => Promise.resolve());

    const { result } = renderHook(() => useChatMessages("d1", "c1", true), {
      wrapper: shared,
    });
    expect(result.current.messages).toHaveLength(1);
    expect(conversations.listMessages).toHaveBeenCalledTimes(1);
  });
});
