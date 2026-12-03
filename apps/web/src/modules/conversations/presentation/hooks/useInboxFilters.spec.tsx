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
      from: null,
      to: null,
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

  it("keeps the tab in the URL, and ignores one that is not a tab", () => {
    const { result } = setup("/inbox?tab=waiting");
    expect(result.current.filters.filter.tab).toBe("waiting");
    act(() => result.current.filters.setTab("groups"));
    expect(result.current.location.search).toBe("?tab=groups");
    act(() => result.current.filters.setTab("all"));
    expect(result.current.location.search).toBe("");

    const { result: posts } = setup("/inbox?tab=posts");
    expect(posts.current.filters.filter.tab).toBe("all");
  });

  it("filters a preset period from the attendant's midnight, with no end", () => {
    vi.setSystemTime(new Date(2026, 11, 3, 15, 30));
    const { result } = setup("/inbox?period=7d");
    expect(result.current.filters.period).toBe("7d");
    expect(result.current.filters.filter.from).toBe(
      new Date(2026, 10, 27).toISOString(),
    );
    expect(result.current.filters.filter.to).toBeNull();
    expect(result.current.filters.isFiltered).toBe(true);

    act(() => result.current.filters.setPeriod("today"));
    expect(result.current.location.search).toBe("?period=today");
    expect(result.current.filters.filter.from).toBe(
      new Date(2026, 11, 3).toISOString(),
    );
  });

  it("takes whole days of a custom period from the URL", () => {
    const { result } = setup("/inbox");
    act(() => result.current.filters.setDays("2026-11-01", "2026-11-15"));
    expect(result.current.location.search).toBe(
      "?period=custom&from=2026-11-01&to=2026-11-15",
    );
    expect(result.current.filters.days).toEqual({
      from: "2026-11-01",
      to: "2026-11-15",
    });
    expect(result.current.filters.filter.from).toBe(
      new Date(2026, 10, 1).toISOString(),
    );
    expect(result.current.filters.filter.to).toBe(
      new Date(new Date(2026, 10, 16).getTime() - 1).toISOString(),
    );
  });

  it("drops the days of a custom period when another is chosen, and clears it", () => {
    const { result } = setup(
      "/inbox?period=custom&from=2026-11-01&to=2026-11-15&tab=unread",
    );
    act(() => result.current.filters.setPeriod("30d"));
    expect(result.current.location.search).toBe("?period=30d&tab=unread");
    act(() => result.current.filters.clear());
    expect(result.current.location.search).toBe("");
    expect(result.current.filters.filter).toMatchObject({
      tab: "all",
      from: null,
      to: null,
    });
    expect(result.current.filters.isFiltered).toBe(false);
  });
});
