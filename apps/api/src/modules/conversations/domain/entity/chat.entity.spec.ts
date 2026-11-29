import { makeChat } from "@modules/conversations/test/chat.factory";

describe("Chat", () => {
  it("knows whether the other side has written", () => {
    expect(makeChat().hasWritten).toBe(true);
    expect(makeChat({ lastInboundAt: null }).hasWritten).toBe(false);
    // Nobody is "contacted first" in a group the number is already in.
    expect(makeChat({ jid: "1@g.us", lastInboundAt: null }).hasWritten).toBe(
      true,
    );
  });

  it("serializes without the device", () => {
    expect(makeChat({ name: "Ana", lastInboundAt: null }).toJSON()).toEqual({
      jid: "ana@lid",
      phone: null,
      name: "Ana",
      isGroup: false,
      lastMessageAt: "2025-01-01T00:00:00.000Z",
      lastInboundAt: null,
    });
  });
});
