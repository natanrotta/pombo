import { isClientMediaUrl, toContent, uploadIdOf } from "./outgoing-content";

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

describe("isClientMediaUrl and uploadIdOf", () => {
  const image = (media: string, uploadId?: string) =>
    ({ type: "image", media, uploadId }) as const;

  it("a URL the client chose is one; our link to an upload is not", () => {
    expect(isClientMediaUrl(image("https://e.com/a"))).toBe(true);
    expect(isClientMediaUrl(image("https://s3.test/a", "u-1"))).toBe(false);
    expect(isClientMediaUrl(image("aGVsbG8="))).toBe(false);
    expect(isClientMediaUrl({ type: "text", text: "https://e.com" })).toBe(
      false,
    );
  });

  it("names the upload a message sends", () => {
    expect(uploadIdOf(image("https://s3.test/a", "u-1"))).toBe("u-1");
    expect(uploadIdOf(image("https://e.com/a"))).toBeNull();
    expect(uploadIdOf({ type: "text", text: "oi" })).toBeNull();
  });
});
