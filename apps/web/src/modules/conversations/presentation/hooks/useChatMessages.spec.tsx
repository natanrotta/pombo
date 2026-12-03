import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { makeMessage } from "@/test/factories";
import { fakeLiveEvents } from "@/test/liveEvents";

const conversations = vi.hoisted(() => ({
  listMessages: vi.fn(),
  findMessage: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({
  repositories: { conversations },
}));

const { useChatMessages, usePrefetchChatMessages } =
  await import("./useChatMessages");
const { holdChatHead, releaseChatHead } = await import("./chatHeadReads");

const message = (id: string, minute: number, text = id) =>
  makeMessage({
    id,
    sentAt: new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString(),
    content: { text },
  });

const page = (
  messages: ReturnType<typeof message>[],
  nextBefore: string | null = null,
) => ({
  messages,
  nextBefore,
  nextAfter: null,
  windowClosesAt: null,
  serverTime: "2026-01-01T12:00:00.000Z",
});

function setup(live = fakeLiveEvents()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <live.Provider>{children}</live.Provider>
    </QueryClientProvider>
  );
  return { client, live, wrapper };
}

const ids = (messages: { id: string }[]) => messages.map(({ id }) => id);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useChatMessages", () => {
  it("opens with the newest page, oldest first, and knows the clock of the server", async () => {
    conversations.listMessages.mockResolvedValue({
      ...page([message("2", 2), message("1", 1)]),
      windowClosesAt: "2026-01-02T12:00:00.000Z",
      // One hour ahead of this computer.
      serverTime: new Date(Date.now() + 3_600_000).toISOString(),
    });
    const { wrapper } = setup();
    const { result } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    await waitFor(() =>
      expect(ids(result.current.messages)).toEqual(["1", "2"]),
    );
    expect(result.current.windowClosesAt).toBe("2026-01-02T12:00:00.000Z");
    expect(result.current.clockOffset).toBeGreaterThan(3_590_000);
    expect(result.current.clockOffset).toBeLessThan(3_610_000);
  });

  // Retargeted on purpose (E23): the conversation was polled every 4 s; the
  // live stream now says what changed.
  it("is never polled: a new message of the chat reads the newest page once for a burst", async () => {
    conversations.listMessages
      .mockResolvedValueOnce(page([message("1", 1)]))
      .mockResolvedValue(page([message("2", 2), message("1", 1)]));
    const { live, wrapper } = setup();
    const { result } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(1));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(conversations.listMessages).toHaveBeenCalledTimes(1);

    live.emit({ type: "message.created", chatId: "other", messageId: "x" });
    live.emit({ type: "message.created", chatId: "c1", messageId: "2" });
    live.emit({ type: "message.updated", chatId: "c1", messageId: "2" });
    live.emit({ type: "media.updated", chatId: "c1", messageId: "2" });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await waitFor(() =>
      expect(ids(result.current.messages)).toEqual(["1", "2"]),
    );
    expect(conversations.listMessages).toHaveBeenCalledTimes(2);
  });

  it("keeps the older pages under a new newest page", async () => {
    conversations.listMessages
      .mockResolvedValueOnce(page([message("3", 3), message("2", 2)], "pos2"))
      .mockResolvedValueOnce(page([message("1", 1)]))
      .mockResolvedValueOnce(page([message("4", 4), message("3", 3)], "pos3"));
    const { live, wrapper } = setup();
    const { result } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.hasOlder).toBe(true));
    act(() => result.current.loadOlder());
    await waitFor(() => expect(result.current.hasOlder).toBe(false));

    live.emit({ type: "message.created", chatId: "c1", messageId: "4" });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await waitFor(() =>
      expect(ids(result.current.messages)).toEqual(["1", "2", "3", "4"]),
    );
    expect(result.current.hasOlder).toBe(false);
    expect(
      conversations.listMessages.mock.calls.map((call) => call[2] as unknown),
    ).toEqual([null, "pos2", null]);
  });

  it("reads only the message that changed below the newest page, and drops one that is gone", async () => {
    conversations.listMessages
      .mockResolvedValueOnce(page([message("3", 3)], "pos3"))
      .mockResolvedValueOnce(page([message("2", 2), message("1", 1)]));
    conversations.findMessage
      .mockResolvedValueOnce(message("2", 2, "editada"))
      .mockResolvedValueOnce(null);
    const { live, wrapper } = setup();
    const { result } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.hasOlder).toBe(true));
    act(() => result.current.loadOlder());
    await waitFor(() => expect(result.current.messages).toHaveLength(3));

    live.emit({ type: "message.updated", chatId: "c1", messageId: "2" });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await waitFor(() =>
      expect(result.current.messages[1].content?.text).toBe("editada"),
    );
    live.emit({ type: "message.updated", chatId: "c1", messageId: "1" });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await waitFor(() =>
      expect(ids(result.current.messages)).toEqual(["2", "3"]),
    );
    expect(conversations.findMessage.mock.calls).toEqual([
      ["d1", "c1", "2"],
      ["d1", "c1", "1"],
    ]);
    expect(conversations.listMessages).toHaveBeenCalledTimes(2);
  });

  it("reads the newest page again after a resync", async () => {
    conversations.listMessages
      .mockResolvedValueOnce(page([message("1", 1)]))
      .mockResolvedValue(page([message("2", 2), message("1", 1)]));
    const { live, wrapper } = setup();
    const { result } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(1));
    live.resync();
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
  });

  it.each([
    ["shows that the chat is gone", ErrorCodes.CHAT_NOT_FOUND, true],
    ["keeps the chat after a 404 of a proxy", "UNKNOWN_ERROR", false],
  ])("%s", async (_name, code, isGone) => {
    conversations.listMessages
      .mockResolvedValueOnce(page([message("1", 1)]))
      .mockRejectedValue(new AppError("x", code, 404));
    const { live, wrapper } = setup();
    const { result } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(1));
    live.resync();
    // The read is tried once more after a second.
    await act(() => vi.advanceTimersByTimeAsync(1_100));
    await waitFor(() => expect(result.current.isGone).toBe(isGone));
    expect(result.current.messages).toHaveLength(1);
  });

  it("writes no newest page while a send holds it, and reads it on release", async () => {
    conversations.listMessages
      .mockResolvedValueOnce(page([message("1", 1)]))
      .mockResolvedValue(page([message("2", 2), message("1", 1)]));
    const { client, live, wrapper } = setup();
    const { result } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.messages).toHaveLength(1));

    // Retargeted on purpose (E23): a send holds the chat through the query
    // client, not through the mounted conversation, so it outlives it.
    act(() => holdChatHead(client, "c1"));
    live.emit({ type: "message.created", chatId: "c1", messageId: "2" });
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(result.current.messages).toHaveLength(1);

    await act(() => releaseChatHead(client, "d1", "c1"));
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
  });

  it("keeps only its newest page once it leaves the screen", async () => {
    conversations.listMessages
      .mockResolvedValueOnce(page([message("2", 2)], "pos2"))
      .mockResolvedValueOnce(page([message("1", 1)]));
    const { client, wrapper } = setup();
    const { result, unmount } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.hasOlder).toBe(true));
    act(() => result.current.loadOlder());
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    unmount();
    const cached = client.getQueryData<{ pages: unknown[] }>([
      "conversations",
      "messages",
      "c1",
    ]);
    expect(cached?.pages).toHaveLength(1);
    expect(
      client.getQueryState(["conversations", "messages", "c1"])?.isInvalidated,
    ).toBe(true);
  });

  it("loads again from its newest page only, not every page it had", async () => {
    conversations.listMessages
      .mockResolvedValueOnce(page([message("2", 2)], "pos2"))
      .mockResolvedValueOnce(page([message("1", 1)]))
      .mockResolvedValue(page([message("3", 3), message("2", 2)], "pos2"));
    const { wrapper } = setup();
    const { result } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.hasOlder).toBe(true));
    act(() => result.current.loadOlder());
    await waitFor(() => expect(result.current.messages).toHaveLength(2));

    await act(() => result.current.refetch());
    await waitFor(() =>
      expect(ids(result.current.messages)).toEqual(["2", "3"]),
    );
    // One read of the newest page, none of the older one.
    expect(conversations.listMessages).toHaveBeenCalledTimes(3);
    expect(conversations.listMessages.mock.calls[2][2]).toBeNull();
  });

  it("is warmed by a prefetch, so it opens with its messages", async () => {
    conversations.listMessages.mockResolvedValue(page([message("1", 1)]));
    const { wrapper } = setup();
    const warm = renderHook(() => usePrefetchChatMessages(), { wrapper });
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

    const { result } = renderHook(() => useChatMessages("d1", "c1"), {
      wrapper,
    });
    expect(result.current.messages).toHaveLength(1);
    expect(conversations.listMessages).toHaveBeenCalledTimes(1);
  });
});
