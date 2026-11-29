import { MESSAGE_STATUSES } from "@pingo/shared-types";
import { makeOutboxMessage } from "@modules/messaging/test/outbox-message.factory";
import { REJECTED_REASON } from "./outbox-message.entity";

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

  it("can be sent again only when it failed or is uncertain", () => {
    const resendable = MESSAGE_STATUSES.filter(
      (status) => makeOutboxMessage({ status }).canResend,
    );
    expect(resendable).toEqual(["UNCERTAIN", "FAILED"]);
  });

  it("what a person rejected cannot be sent again", () => {
    expect(
      makeOutboxMessage({ status: "FAILED", failureReason: REJECTED_REASON })
        .canResend,
    ).toBe(false);
  });

  it("toReview shows the text, the caption or the reaction", () => {
    const recipient = { jid: "9@lid", phone: null, name: "Ana" };
    const text = (content: object | null): string | null =>
      makeOutboxMessage({ content }).toReview(recipient).text;

    expect(text({ text: "oi" })).toBe("oi");
    expect(text({ emoji: "👍" })).toBe("👍");
    expect(text({ media: "https://e.com/a.png" })).toBeNull();
    expect(text(null)).toBeNull();
    expect(
      makeOutboxMessage({ isFirstContact: true }).toReview(recipient),
    ).toMatchObject({ recipient, isFirstContact: true, source: "mcp" });
  });
});
