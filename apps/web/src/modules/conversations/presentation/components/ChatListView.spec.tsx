import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { VirtuosoMockContext } from "react-virtuoso";
import { makeChat } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import { ChatListView } from "./ChatListView";

/** jsdom lays nothing out: Virtuoso is told the size of the screen and of a
 *  line, as a browser would measure them. */
const VIEWPORT_PX = 600;
const ROW_PX = 60;

/** Built here, for the test only: no fixture of this size ships. */
const manyChats = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    makeChat({ id: `c${index}`, name: `Pessoa ${index}` }),
  );

const renderList = (ui: ReactElement) =>
  renderWithProviders(
    <VirtuosoMockContext.Provider
      value={{ viewportHeight: VIEWPORT_PX, itemHeight: ROW_PX }}
    >
      <div style={{ height: VIEWPORT_PX }}>{ui}</div>
    </VirtuosoMockContext.Provider>,
  );

const props = () => ({
  deviceNames: new Map([["d1", "Vendas"]]),
  selectedId: null,
  now: Date.parse("2026-01-01T12:00:00Z"),
  hasNextPage: false,
  isFetchingNextPage: false,
  hasLoadMoreFailed: false,
  onLoadMore: vi.fn(),
  onOpen: vi.fn(),
  onPrefetch: vi.fn(),
});

const list = () => screen.getByRole("listbox", { name: "Conversas" });
const active = () =>
  document.getElementById(list().getAttribute("aria-activedescendant") ?? "");

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("ChatListView", () => {
  it("keeps only a window of 10,000 conversations in the page", () => {
    renderList(<ChatListView chats={manyChats(10_000)} {...props()} />);
    const drawn = screen.getAllByRole("option");
    // The screen and the margin around it: a few dozen lines, never all.
    expect(drawn.length).toBeGreaterThan(5);
    expect(drawn.length).toBeLessThan(40);
    expect(drawn[0]).toHaveTextContent("Pessoa 0");
    // Each says where it is in the whole list.
    expect(drawn[3]).toHaveAttribute("aria-posinset", "4");
    expect(drawn[3]).toHaveAttribute("aria-setsize", "10000");
  });

  it("does not know the size of a list with more pages", () => {
    renderList(
      <ChatListView chats={manyChats(10_000)} {...props()} hasNextPage />,
    );
    expect(screen.getAllByRole("option")[0]).toHaveAttribute(
      "aria-setsize",
      "-1",
    );
  });

  it("names the keyboard's line only while it is in the page", () => {
    renderList(<ChatListView chats={manyChats(10_000)} {...props()} />);
    act(() => list().focus());
    expect(list()).toHaveAttribute("aria-activedescendant", "inbox-chat-c0");

    // A wheel scroll far down: line 0 leaves the page.
    const scroller = document.querySelector<HTMLElement>(
      "[data-virtuoso-scroller]",
    );
    if (!scroller) throw new Error("no scroller");
    act(() => {
      scroller.scrollTop = ROW_PX * 5_000;
      fireEvent.scroll(scroller);
    });
    expect(screen.queryByRole("option", { name: /Pessoa 0 / })).toBeNull();
    expect(list()).not.toHaveAttribute("aria-activedescendant");
  });

  it("moves with the arrows and Home or End, and opens with Enter", () => {
    const chats = manyChats(10_000);
    const view = props();
    renderList(<ChatListView chats={chats} {...view} />);
    act(() => list().focus());
    expect(active()).toHaveTextContent("Pessoa 0");

    fireEvent.keyDown(list(), { key: "ArrowDown" });
    fireEvent.keyDown(list(), { key: "ArrowDown" });
    fireEvent.keyDown(list(), { key: "ArrowUp" });
    expect(active()).toHaveTextContent("Pessoa 1");
    fireEvent.keyDown(list(), { key: "Enter" });
    expect(view.onOpen).toHaveBeenCalledWith(chats[1]);

    fireEvent.keyDown(list(), { key: "PageDown" });
    expect(list()).toHaveAttribute("aria-activedescendant", "inbox-chat-c11");
    fireEvent.keyDown(list(), { key: "End" });
    expect(list()).toHaveAttribute("aria-activedescendant", "inbox-chat-c9999");
    fireEvent.keyDown(list(), { key: "Home" });
    expect(list()).toHaveAttribute("aria-activedescendant", "inbox-chat-c0");
  });

  it("starts the keyboard on the open conversation", () => {
    renderList(
      <ChatListView chats={manyChats(5)} {...props()} selectedId="c3" />,
    );
    act(() => list().focus());
    expect(list()).toHaveAttribute("aria-activedescendant", "inbox-chat-c3");
    expect(screen.getByRole("option", { name: /Pessoa 3/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("warms the conversation the keyboard rests on", () => {
    const chats = manyChats(5);
    const view = props();
    renderList(<ChatListView chats={chats} {...view} />);
    act(() => list().focus());
    fireEvent.keyDown(list(), { key: "ArrowDown" });
    fireEvent.keyDown(list(), { key: "ArrowDown" });
    act(() => vi.advanceTimersByTime(200));
    // Only where it stopped.
    expect(view.onPrefetch).toHaveBeenCalledTimes(1);
    expect(view.onPrefetch).toHaveBeenCalledWith(chats[2]);
  });

  it("asks for the next page at the end, once at a time", () => {
    const view = props();
    const { rerender } = renderList(
      <ChatListView chats={manyChats(5)} {...view} hasNextPage />,
    );
    expect(view.onLoadMore).toHaveBeenCalled();

    view.onLoadMore.mockClear();
    rerender(
      <VirtuosoMockContext.Provider
        value={{ viewportHeight: VIEWPORT_PX, itemHeight: ROW_PX }}
      >
        <div style={{ height: VIEWPORT_PX }}>
          <ChatListView
            chats={manyChats(6)}
            {...view}
            hasNextPage
            isFetchingNextPage
          />
        </div>
      </VirtuosoMockContext.Provider>,
    );
    expect(view.onLoadMore).not.toHaveBeenCalled();
    expect(list()).toHaveAttribute("aria-busy", "true");
  });

  it("asks again by hand, and only then, when the next page failed", () => {
    const view = props();
    renderList(
      <ChatListView
        chats={manyChats(5)}
        {...view}
        hasNextPage
        hasLoadMoreFailed
      />,
    );
    expect(view.onLoadMore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(view.onLoadMore).toHaveBeenCalledTimes(1);
    // The listbox holds only the conversations.
    expect(within(list()).queryByRole("button")).toBeNull();
    expect(screen.getAllByRole("option")).toHaveLength(5);
  });
});
