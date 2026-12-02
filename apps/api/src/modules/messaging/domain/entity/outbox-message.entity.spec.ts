import { makeOutboxMessage } from "@modules/messaging/test/outbox-message.factory";

describe("OutboxMessage", () => {
  it("toJSON never carries the recipient or the content", () => {
    const json = makeOutboxMessage({
      id: "m",
      toJid: "5511@s.whatsapp.net",
      content: { text: "segredo" },
      status: "FAILED",
      failureReason: "expired",
    }).toJSON();
    expect(json).toEqual({
      messageId: "m",
      status: "FAILED",
      failureReason: "expired",
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2025-01-01T00:00:00.000Z",
    });
  });
});
