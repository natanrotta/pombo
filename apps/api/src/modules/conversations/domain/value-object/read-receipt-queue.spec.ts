import { CHAT_READ_RECEIPT_QUEUE } from "./read-receipt-queue";

describe("CHAT_READ_RECEIPT_QUEUE", () => {
  const readAt = "2025-01-01T10:00:00.000Z";

  it("has one job per mark of a chat, with a key without a colon", () => {
    const key = CHAT_READ_RECEIPT_QUEUE.key({ chatId: "chat-1", readAt });
    expect(key).toBe(`chat-1@${Date.parse(readAt)}`);
    expect(key).not.toContain(":");
    expect(
      CHAT_READ_RECEIPT_QUEUE.key({
        chatId: "chat-1",
        readAt: "2025-01-01T10:00:01.000Z",
      }),
    ).not.toBe(key);
  });

  it("only takes a chat and an instant", () => {
    expect(
      CHAT_READ_RECEIPT_QUEUE.schema.safeParse({ chatId: "chat-1", readAt })
        .success,
    ).toBe(true);
    expect(
      CHAT_READ_RECEIPT_QUEUE.schema.safeParse({ chatId: "chat-1" }).success,
    ).toBe(false);
    expect(
      CHAT_READ_RECEIPT_QUEUE.schema.safeParse({ chatId: "", readAt }).success,
    ).toBe(false);
  });
});
