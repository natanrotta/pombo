import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";
import { mergeRecentMessages } from "./mergeRecentMessages";

const message = (
  number: number,
  overrides: Partial<ChatMessage> = {},
): ChatMessage => ({
  id: `m${number}`,
  chatJid: "ana@lid",
  waMessageId: `WA${number}`,
  senderName: null,
  fromMe: true,
  status: "SERVER_ACK",
  type: "text",
  content: { text: String(number) },
  sentAt: new Date(Date.UTC(2026, 0, 1, 12, number)).toISOString(),
  ...overrides,
});
/** Newest first. */
const page = (
  from: number,
  to: number,
  nextBefore: string | null = `before-${to}`,
) => ({
  messages: Array.from({ length: from - to + 1 }, (_, index) =>
    message(from - index),
  ),
  nextBefore,
});
const ids = ({ messages }: { messages: ChatMessage[] }) =>
  messages.map(({ id }) => id);

describe("mergeRecentMessages", () => {
  it("adds what is new and keeps where the older pages start", () => {
    const merged = mergeRecentMessages(page(5, 1), page(7, 3));
    expect(ids(merged)).toEqual(["m7", "m6", "m5", "m4", "m3", "m2", "m1"]);
    expect(merged.nextBefore).toBe("before-1");
  });

  it("takes the new status of a message", () => {
    const read = { ...page(5, 2) };
    read.messages = [message(5, { status: "READ" }), ...page(4, 2).messages];
    expect(mergeRecentMessages(page(5, 1), read).messages[0]?.status).toBe(
      "READ",
    );
  });

  it("keeps everything after many polls", () => {
    let current = page(20, 1, null);
    for (let newest = 21; newest <= 100; newest += 1) {
      current = mergeRecentMessages(current, page(newest, newest - 19));
    }
    expect(current.messages).toHaveLength(100);
    expect(new Set(ids(current)).size).toBe(100);
    expect(current.nextBefore).toBeNull();
  });

  it("starts again when messages in between may be missing", () => {
    const latest = page(50, 31);
    expect(mergeRecentMessages(page(20, 1), latest)).toBe(latest);
  });

  it("breaks a tie of the same second by the id, as the API does", () => {
    const sentAt = "2026-01-01T12:00:00.000Z";
    const [a, b, c] = [1, 2, 3].map((n) => message(n, { sentAt }));
    const merged = mergeRecentMessages(
      { messages: [b!, a!], nextBefore: "start" },
      { messages: [c!, b!], nextBefore: "other" },
    );
    expect(ids(merged)).toEqual(["m3", "m2", "m1"]);
  });

  it("uses the newest page when there is nothing before it, or it is empty", () => {
    const latest = page(3, 1, null);
    expect(mergeRecentMessages(undefined, latest)).toBe(latest);
    const empty = { messages: [], nextBefore: null };
    expect(mergeRecentMessages(latest, empty)).toBe(empty);
  });
});
