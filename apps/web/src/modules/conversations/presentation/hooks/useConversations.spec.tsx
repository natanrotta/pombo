import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { makeChat } from "@/test/factories";
import { fakeLiveEvents } from "@/test/liveEvents";

const conversations = vi.hoisted(() => ({
  findInboxChats: vi.fn(),
  getSummary: vi.fn(),
  markRead: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({
  repositories: { conversations },
}));

const { useAutoMarkRead, useInboxSummary, useMarkChatRead } =
  await import("./useConversations");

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

describe("useAutoMarkRead", () => {
  const unread = makeChat({
    unreadCount: 2,
    lastMessageAt: "2026-01-01T12:00:00Z",
  });
  const later = (minute: number) => ({
    ...unread,
    unreadCount: 1,
    lastMessageAt: `2026-01-01T12:${String(minute).padStart(2, "0")}:00Z`,
  });

  function setup(isOnScreen = true) {
    return renderHook(
      ({ chat, isOnScreen: onScreen }) => useAutoMarkRead(chat, onScreen),
      {
        wrapper: wrapper(),
        initialProps: { chat: unread, isOnScreen },
      },
    );
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    conversations.markRead.mockResolvedValue({ read: 1 });
    conversations.findInboxChats.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("marks what is unread once it stayed a moment on screen, and again for what comes after", async () => {
    const { rerender } = setup(false);
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(conversations.markRead).not.toHaveBeenCalled();

    rerender({ chat: unread, isOnScreen: true });
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(conversations.markRead).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(conversations.markRead).toHaveBeenCalledTimes(1);

    rerender({ chat: { ...unread }, isOnScreen: true });
    rerender({ chat: { ...unread, unreadCount: 0 }, isOnScreen: true });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(conversations.markRead).toHaveBeenCalledTimes(1);

    rerender({ chat: later(5), isOnScreen: true });
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(conversations.markRead).toHaveBeenCalledTimes(2);
  });

  it("marks a chat that is on screen from the first render in strict mode", async () => {
    renderHook(() => useAutoMarkRead(unread, true), {
      wrapper: wrapper(),
      reactStrictMode: true,
    });
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(conversations.markRead).toHaveBeenCalledTimes(1);
  });

  it("reads nothing when the chat is left, or scrolled away from, before the moment passes", async () => {
    const { rerender, unmount } = setup();
    await act(() => vi.advanceTimersByTimeAsync(500));
    rerender({ chat: unread, isOnScreen: false });
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(conversations.markRead).not.toHaveBeenCalled();

    rerender({ chat: unread, isOnScreen: true });
    await act(() => vi.advanceTimersByTimeAsync(500));
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(conversations.markRead).not.toHaveBeenCalled();
  });

  it("marks at most once every few seconds while messages keep coming, the newest then", async () => {
    const { rerender } = setup();
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(conversations.markRead).toHaveBeenCalledTimes(1);

    for (const minute of [1, 2, 3, 4]) {
      rerender({ chat: later(minute), isOnScreen: true });
      await act(() => vi.advanceTimersByTimeAsync(500));
    }
    expect(conversations.markRead).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    expect(conversations.markRead).toHaveBeenCalledTimes(2);
    expect(conversations.markRead).toHaveBeenLastCalledWith(
      expect.objectContaining({ lastMessageAt: "2026-01-01T12:04:00Z" }),
    );
  });

  it("tries a mark that failed again", async () => {
    conversations.markRead.mockRejectedValueOnce(new Error("offline"));
    const { rerender } = setup();
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(conversations.markRead).toHaveBeenCalledTimes(1);

    // The same unread, seen again after a moment away.
    rerender({ chat: unread, isOnScreen: false });
    rerender({ chat: unread, isOnScreen: true });
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(conversations.markRead).toHaveBeenCalledTimes(2);
  });

  it("tries a failed mark once more by itself, and then stops for that unread", async () => {
    conversations.markRead.mockRejectedValue(new Error("offline"));
    setup();
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(conversations.markRead).toHaveBeenCalledTimes(1);

    // No change on screen: the failure alone brings the second try.
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(conversations.markRead).toHaveBeenCalledTimes(2);

    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(conversations.markRead).toHaveBeenCalledTimes(2);
  });

  it("marks again when the count changes or a message comes after the marks ran out", async () => {
    conversations.markRead.mockRejectedValue(new Error("offline"));
    const { rerender } = setup();
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(conversations.markRead).toHaveBeenCalledTimes(2);

    conversations.markRead.mockResolvedValue({ read: 1 });
    rerender({ chat: { ...unread, unreadCount: 3 }, isOnScreen: true });
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(conversations.markRead).toHaveBeenCalledTimes(3);

    rerender({ chat: later(7), isOnScreen: true });
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(conversations.markRead).toHaveBeenCalledTimes(4);
    expect(conversations.markRead).toHaveBeenLastCalledWith(
      expect.objectContaining({ lastMessageAt: "2026-01-01T12:07:00Z" }),
    );
  });
});
