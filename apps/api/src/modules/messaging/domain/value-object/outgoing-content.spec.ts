import {
  isClientMediaUrl,
  toContent,
  toPreview,
  uploadIdOf,
} from "./outgoing-content";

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
    expect(toContent({ type: "revoke", targetMessageId: "t" })).toEqual({
      targetMessageId: "t",
    });
    const location = { latitude: -23.5, longitude: -46.6, name: "Loja" };
    expect(
      toContent({ type: "location", location, quotedMessageId: "q" }),
    ).toEqual({ location, quotedMessageId: "q" });
    const contacts = [{ name: "Ana", phones: ["5511999990000"] }];
    expect(toContent({ type: "contacts", contacts })).toEqual({
      contacts,
      quotedMessageId: undefined,
    });
    expect(toContent({ type: "gif", media: "https://e.com/a.mp4" })).toEqual({
      media: "https://e.com/a.mp4",
      text: undefined,
      fileName: undefined,
      quotedMessageId: undefined,
    });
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

describe("toPreview", () => {
  it("shows a text as it is", () => {
    expect(
      toPreview({ type: "text", text: "oi", quotedMessageId: "q" }),
    ).toEqual({ type: "text", content: { text: "oi" } });
  });

  it("a file shows its caption and its name, and never where it comes from", () => {
    expect(
      toPreview({
        type: "document",
        media: "https://e.com/a.pdf?sig=1",
        caption: "veja",
        fileName: "a.pdf",
      }),
    ).toEqual({
      type: "document",
      content: { text: "veja", media: { fileName: "a.pdf" } },
    });
    expect(toPreview({ type: "image", media: "aGk=" })).toEqual({
      type: "image",
      content: { media: {} },
    });
  });

  it("a GIF is a video that loops", () => {
    expect(toPreview({ type: "gif", media: "https://e.com/a.mp4" })).toEqual({
      type: "video",
      content: { media: { gif: true } },
    });
  });

  it("a location and contacts keep only what the chat shows", () => {
    expect(
      toPreview({
        type: "location",
        location: { latitude: 1, longitude: 2, name: "Loja" },
      }),
    ).toEqual({
      type: "location",
      content: { location: { latitude: 1, longitude: 2, name: "Loja" } },
    });
    expect(
      toPreview({
        type: "contacts",
        contacts: [{ name: "Ana", phones: ["5511999990000"] }],
      }),
    ).toEqual({
      type: "contact",
      content: { contacts: [{ name: "Ana", phones: ["5511999990000"] }] },
    });
  });

  it.each([
    { type: "reaction", emoji: "👍", targetMessageId: "t" },
    { type: "revoke", targetMessageId: "t" },
  ] as const)("a $type is no message: its row carries nothing", (message) => {
    expect(toPreview(message)).toEqual({ type: message.type, content: {} });
  });
});
