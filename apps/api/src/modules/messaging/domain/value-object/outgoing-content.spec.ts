import { toContent } from "./outgoing-content";

// The connector parses exactly these field names (`outbox.Outgoing` in Go).
describe("toContent", () => {
  it("maps each kind to the fields the connector reads", () => {
    expect(
      toContent({ type: "text", text: "oi", quotedMessageId: "q" }),
    ).toEqual({ text: "oi", quotedMessageId: "q" });
    expect(
      toContent({
        type: "document",
        media: "https://e.com/a.pdf",
        caption: "veja",
        fileName: "a.pdf",
      }),
    ).toEqual({
      media: "https://e.com/a.pdf",
      text: "veja",
      fileName: "a.pdf",
    });
    expect(
      toContent({ type: "reaction", emoji: "", targetMessageId: "t" }),
    ).toEqual({ emoji: "", targetMessageId: "t" });
  });
});
