import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const conversations = vi.hoisted(() => ({
  listChats: vi.fn(),
  listMessages: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({
  repositories: { conversations },
}));
vi.mock("@/core/query/useErrorHandler", () => ({
  useErrorHandler: () => ({ handleError: vi.fn() }),
}));

const { useChatMessages, useChats, useRefreshChatMessages } =
  await import("./useConversations");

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

describe("useChatMessages", () => {
  const message = (id: string, minute: number) => ({
    id,
    sentAt: new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString(),
  });

  it("loads older pages once, and a poll asks only for the newest one", async () => {
    conversations.listMessages
      .mockResolvedValueOnce({
        messages: [message("3", 3), message("2", 2)],
        nextBefore: "pos2",
      })
      .mockResolvedValueOnce({
        messages: [message("1", 1)],
        nextBefore: null,
      })
      .mockResolvedValueOnce({
        messages: [message("4", 4), message("3", 3)],
        nextBefore: "pos3",
      });
    const { result } = renderHook(
      () => ({
        chat: useChatMessages("d1", "ana"),
        refresh: useRefreshChatMessages("d1", "ana"),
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
