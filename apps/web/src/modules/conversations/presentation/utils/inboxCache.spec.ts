import { describe, expect, it } from "vitest";
import { makeChat } from "@/test/factories";
import {
  comesBefore,
  mergeInboxHead,
  patchInbox,
  trimInbox,
  type InboxCache,
  type InboxCachePage,
} from "./inboxCache";

/** A chat whose last message was at minute `minute` of the day. */
const at = (id: string, minute: number, unreadCount = 0) =>
  makeChat({
    id,
    unreadCount,
    lastMessageAt: new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString(),
  });

const cache = (
  ...pages: [ReturnType<typeof at>[], string | null][]
): InboxCache<InboxCachePage> => ({
  pages: pages.map(([chats, nextCursor]) => ({ chats, nextCursor })),
  pageParams: pages.map((_, index) => (index === 0 ? null : `p${index}`)),
});

const ids = (data: InboxCache<InboxCachePage>) =>
  data.pages.map((page) => page.chats.map(({ id }) => id));

describe("comesBefore", () => {
  it("puts the newest message first, then the greater id, then no message", () => {
    expect(comesBefore(at("a", 5), at("b", 4))).toBe(true);
    expect(comesBefore(at("b", 4), at("a", 4))).toBe(true);
    expect(comesBefore(makeChat({ id: "z" }), at("a", 0))).toBe(false);
  });
});

describe("patchInbox", () => {
  const loaded = () =>
    cache(
      [[at("a", 9), at("b", 8), at("c", 7)], "p1"],
      [[at("d", 6), at("e", 5)], "p2"],
    );

  it("moves a chat with a new message to the top, with its new count", () => {
    const result = patchInbox(loaded(), [at("d", 10, 2)], ["d"]);
    expect(ids(result)).toEqual([["d", "a", "b", "c"], ["e"]]);
    expect(result.pages[0].chats[0].unreadCount).toBe(2);
  });

  it("adds a new chat, and takes out one that left the filter", () => {
    const result = patchInbox(loaded(), [at("new", 11)], ["new", "b"]);
    expect(ids(result)).toEqual([
      ["new", "a", "c"],
      ["d", "e"],
    ]);
  });

  it("leaves a chat below everything loaded to the next page", () => {
    const result = patchInbox(loaded(), [at("old", 1)], ["old"]);
    expect(ids(result)).toEqual([
      ["a", "b", "c"],
      ["d", "e"],
    ]);
  });

  it("adds it at the end once the list is all loaded", () => {
    const all = cache([[at("a", 9), at("b", 8)], null]);
    expect(ids(patchInbox(all, [at("old", 1)], ["old"]))).toEqual([
      ["a", "b", "old"],
    ]);
  });

  it("never lists a chat with no message, even once the list is all loaded", () => {
    // "Nova conversa": the API finds it by its id; no list has it yet.
    const all = cache([[at("a", 9)], null]);
    const empty = makeChat({
      id: "new",
      lastMessage: null,
      lastMessageAt: null,
    });
    expect(ids(patchInbox(all, [empty], ["new"]))).toEqual([["a"]]);
  });

  it("keeps the pages that did not change", () => {
    const before = loaded();
    const result = patchInbox(before, [at("a", 12)], ["a"]);
    expect(result.pages[1]).toBe(before.pages[1]);
  });
});

describe("mergeInboxHead", () => {
  it("takes the fresh first page as the truth down to its last chat", () => {
    const loaded = cache(
      [[at("a", 9), at("b", 8), at("c", 7), at("d", 6)], "p1"],
      [[at("e", 5), at("f", 4)], "p2"],
    );
    // "b" was read on a filtered tab; "x" arrived; the page ends at "c".
    const head = {
      chats: [at("x", 11), at("a", 9), at("c", 7)],
      nextCursor: "h1",
    };
    const result = mergeInboxHead(loaded, head);
    expect(ids(result)).toEqual([
      ["x", "a", "c", "d"],
      ["e", "f"],
    ]);
    // The next page still starts where it did.
    expect(result.pages[0].nextCursor).toBe("p1");
    expect(result.pageParams).toEqual(loaded.pageParams);
  });

  it("is the whole list when the fresh page is all there is", () => {
    const loaded = cache([[at("a", 9)], "p1"], [[at("b", 8)], null]);
    const head = { chats: [at("a", 9)], nextCursor: null };
    const result = mergeInboxHead(loaded, head);
    expect(ids(result)).toEqual([["a"]]);
    expect(result.pageParams).toEqual([null]);
  });
});

describe("trimInbox", () => {
  it("keeps only the first page", () => {
    const loaded = cache([[at("a", 9)], "p1"], [[at("b", 8)], null]);
    const result = trimInbox(loaded);
    expect(ids(result)).toEqual([["a"]]);
    expect(result.pageParams).toEqual([null]);
    const single = cache([[at("a", 9)], null]);
    expect(trimInbox(single)).toBe(single);
  });
});
