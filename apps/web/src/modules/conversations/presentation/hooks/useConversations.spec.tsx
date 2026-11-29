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

const { useChatMessages, useChats } = await import("./useConversations");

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

  it("asks nothing without a device", () => {
    renderHook(() => useChats("", ""), { wrapper: wrapper() });
    expect(conversations.listChats).not.toHaveBeenCalled();
  });
});

describe("useChatMessages", () => {
  it("loads older pages from the position the API returned", async () => {
    conversations.listMessages
      .mockResolvedValueOnce({ messages: [{ id: "2" }], nextBefore: "pos" })
      .mockResolvedValueOnce({ messages: [{ id: "1" }], nextBefore: null });
    const { result } = renderHook(() => useChatMessages("d1", "ana"), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.hasNextPage).toBe(false));

    expect(
      conversations.listMessages.mock.calls.map((call) => call[2] as unknown),
    ).toEqual([null, "pos"]);
  });
});
