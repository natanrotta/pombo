import { OFFICIAL_MEDIA } from "@pingo/shared-types";
import {
  mediaIdOf,
  mediaTypeOf,
  toMetaMedia,
  toOutgoing,
  toStoredContent,
} from "./official-outgoing";

describe("official outgoing messages", () => {
  it.each([
    [{ mediaId: "900" }, { id: "900" }],
    [{ url: "https://x.test/a.png" }, { link: "https://x.test/a.png" }],
  ])("a file is %j", (media, expected) => {
    expect(toMetaMedia(media)).toEqual(expected);
  });

  describe("each type, for Meta and for the chat", () => {
    const media = { mediaId: "900" };

    it("text", () => {
      const message = { type: "text", text: "oi" } as const;
      expect(toOutgoing(message)).toEqual({
        type: "text",
        text: { body: "oi", preview_url: true },
      });
      expect(toStoredContent(message)).toEqual({ text: "oi" });
    });

    it("image", () => {
      const message = { type: "image", media } as const;
      expect(toOutgoing(message)).toEqual({
        type: "image",
        image: { id: "900" },
      });
      expect(toStoredContent(message)).toEqual({ media: {} });
      expect(toOutgoing({ ...message, caption: "Olha" })).toEqual({
        type: "image",
        image: { id: "900", caption: "Olha" },
      });
      expect(toStoredContent({ ...message, caption: "Olha" })).toEqual({
        media: {},
        text: "Olha",
      });
    });

    it("audio", () => {
      const message = {
        type: "audio",
        media: { url: "https://x.test/a.ogg" },
      } as const;
      expect(toOutgoing(message)).toEqual({
        type: "audio",
        audio: { link: "https://x.test/a.ogg" },
      });
      expect(toStoredContent(message)).toEqual({ media: {} });
    });

    it("document", () => {
      const message = {
        type: "document",
        media,
        fileName: "nota.pdf",
      } as const;
      expect(toOutgoing(message)).toEqual({
        type: "document",
        document: { id: "900", filename: "nota.pdf" },
      });
      expect(toStoredContent(message)).toEqual({
        media: { fileName: "nota.pdf" },
      });
      expect(toOutgoing({ ...message, caption: "A nota" })).toEqual({
        type: "document",
        document: { id: "900", filename: "nota.pdf", caption: "A nota" },
      });
      expect(toStoredContent({ ...message, caption: "A nota" })).toEqual({
        media: { fileName: "nota.pdf" },
        text: "A nota",
      });
    });
  });

  describe("mediaIdOf", () => {
    it.each([
      ["sent by us", { type: "image", image: { id: "900" } }, "900"],
      [
        "received",
        { id: "wamid.1", type: "audio", audio: { id: "901", voice: true } },
        "901",
      ],
      [
        "sent from a URL",
        { type: "image", image: { link: "https://x" } },
        null,
      ],
      ["a text", { type: "text", text: { body: "oi" } }, null],
      ["without its content", { type: "image" }, null],
      ["an id that is not a text", { type: "image", image: { id: 1 } }, null],
      ["an object without a type", {}, null],
      ["one that cannot be opened any more", null, null],
    ])("%s", (_name, raw, expected) => {
      expect(mediaIdOf(raw)).toBe(expected);
    });
  });

  describe("mediaTypeOf", () => {
    it.each(
      Object.entries(OFFICIAL_MEDIA).flatMap(([type, { mimeTypes }]) =>
        mimeTypes.map((mimeType) => [mimeType, type] as const),
      ),
    )("%s is %s", (mimeType, type) => {
      expect(mediaTypeOf(mimeType)).toEqual({ type, mimeType });
    });

    it("ignores the parameters, the spaces and the case", () => {
      expect(mediaTypeOf(" Audio/OGG ; codecs=opus")).toEqual({
        type: "audio",
        mimeType: "audio/ogg",
      });
    });

    it.each(["", "text/html", "image/svg+xml", "video/mp4", "image/"])(
      "refuses %j",
      (contentType) => {
        expect(mediaTypeOf(contentType)).toBeNull();
      },
    );
  });
});
