import { describe, expect, it } from "vitest";
import { mediaPreview } from "./mediaPreview";

describe("mediaPreview", () => {
  it("ignores the parameters and the case of the type", () => {
    expect(mediaPreview("audio/ogg; codecs=opus")).toEqual({
      kind: "audio",
      mimeType: "audio/ogg",
    });
    expect(mediaPreview("Image/PNG")?.kind).toBe("image");
  });

  it.each([
    undefined,
    "",
    "text/html",
    "image/svg+xml",
    "application/pdf",
    "constructor",
    "image/png, text/html",
  ])("never shows %j inside the page", (mimeType) => {
    expect(mediaPreview(mimeType)).toBeNull();
  });
});
