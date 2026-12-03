import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { useInboxFilters } from "./useInboxFilters";

const KNOWN = new Set(["sales", "support"]);

function setup(url: string, known: ReadonlySet<string> | null = KNOWN) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  );
  return renderHook(
    () => ({ filters: useInboxFilters(known), location: useLocation() }),
    { wrapper },
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useInboxFilters", () => {
  it("starts on every chat", () => {
    const { result } = setup("/inbox");
    expect(result.current.filters.filter).toEqual({
      tab: "all",
      channel: null,
      deviceIds: [],
      search: "",
    });
    expect(result.current.filters.isFiltered).toBe(false);
  });

  it("takes the devices of the link, only those the account has", () => {
    const { result } = setup("/inbox?device=support&device=gone");
    expect(result.current.filters.filter.deviceIds).toEqual(["support"]);
    expect(result.current.filters.isFiltered).toBe(true);
  });

  it("keeps the devices of the link while the account's are not known", () => {
    const { result } = setup("/inbox?device=support", null);
    expect(result.current.filters.filter.deviceIds).toEqual(["support"]);
  });

  it("adds and removes a device in the URL", () => {
    const { result } = setup("/inbox?device=support");
    act(() => result.current.filters.toggleDevice("sales"));
    expect(result.current.filters.filter.deviceIds).toEqual([
      "sales",
      "support",
    ]);
    act(() => result.current.filters.toggleDevice("support"));
    expect(result.current.location.search).toBe("?device=sales");
  });

  it("searches what was typed, after a pause, never in the URL", () => {
    const { result } = setup("/inbox");
    act(() => result.current.filters.setSearch("  ana "));
    expect(result.current.filters.search).toBe("  ana ");
    expect(result.current.filters.filter.search).toBe("");
    act(() => vi.advanceTimersByTime(300));
    expect(result.current.filters.filter.search).toBe("ana");
    expect(result.current.location.search).toBe("");
  });

  it("clears every filter at once, and keeps the open chat", () => {
    const { result } = setup("/inbox?device=sales&chat=c1");
    act(() => {
      result.current.filters.setTab("unread");
      result.current.filters.setChannel("INSTAGRAM");
    });
    expect(result.current.filters.isFiltered).toBe(true);
    act(() => result.current.filters.clear());
    expect(result.current.filters.filter).toMatchObject({
      tab: "all",
      channel: null,
      deviceIds: [],
    });
    expect(result.current.filters.selectedChatId).toBe("c1");
  });

  it("opens and closes a chat through the URL", () => {
    const { result } = setup("/inbox?device=sales");
    act(() => result.current.filters.openChat("c1"));
    expect(result.current.filters.selectedChatId).toBe("c1");
    expect(result.current.location.search).toBe("?device=sales&chat=c1");
    act(() => result.current.filters.openChat("c2"));
    expect(result.current.filters.selectedChatId).toBe("c2");
    act(() => result.current.filters.closeChat());
    expect(result.current.filters.selectedChatId).toBeNull();
    expect(result.current.location.search).toBe("?device=sales");
  });
});
