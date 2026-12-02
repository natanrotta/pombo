import { expect, it } from "vitest";
import { toInstagramContent } from "./instagramReplyContent";

it("sends a text as it is, and an image by the id of its upload", () => {
  expect(toInstagramContent({ type: "text", text: "oi" })).toEqual({
    type: "text",
    text: "oi",
  });
  expect(
    toInstagramContent({
      type: "image",
      media: { mediaId: "abc.png", mimeType: "image/png", sizeBytes: 1 },
      fileName: "foto.png",
    }),
  ).toEqual({ type: "image", media: { mediaId: "abc.png" } });
});
