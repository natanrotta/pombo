import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const conversations = vi.hoisted(() => ({
  listChats: vi.fn(),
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
  useChats,
  useInboxSummary,
  useMarkChatRead,
  useRefreshChatMessages,
} = await import("./useConversations");

function wrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useChats", () => {
  const render = () =>
    renderHook(
      ({ deviceId, search }: { deviceId: string; search: string }) =>
        useChats(deviceId, search),
      {
        wrapper: wrapper(),
        initialProps: { deviceId: "d1", search: "" },
      },
    );

  beforeEach(() => {
    // Only the first request answers: the next ones stay loading.
    conversations.listChats
      .mockReturnValue(new Promise(() => undefined))
      .mockResolvedValueOnce([{ jid: "ana" }]);
  });

  it("keeps the list on screen while a search loads", async () => {
    const { result, rerender } = render();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    rerender({ deviceId: "d1", search: "a" });
    expect(result.current.data).toEqual([{ jid: "ana" }]);
  });

  it("never shows one device's conversations under another", async () => {
    const { result, rerender } = render();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    rerender({ deviceId: "d2", search: "" });
    expect(result.current.data).toBeUndefined();
  });

  it("asks nothing while it is off", () => {
    renderHook(() => useChats("", "", false), { wrapper: wrapper() });
    expect(conversations.listChats).not.toHaveBeenCalled();
  });
});

describe("useInboxSummary", () => {
  const summary = (unreadChats: number) => ({
    unreadChats,
    serverTime: "2026-01-01T12:00:00.000Z",
  });

  it("says whether any chat of the account is unread, and keeps asking", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      conversations.getSummary
        .mockResolvedValueOnce(summary(0))
        .mockResolvedValue(summary(3));
      const { result } = renderHook(() => useInboxSummary(), {
        wrapper: wrapper(),
      });
      await waitFor(() => expect(result.current.data).toBe(false));
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      await waitFor(() => expect(result.current.data).toBe(true));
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
});
