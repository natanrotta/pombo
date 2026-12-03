import { avatarKey, baseMimeType, isInlineType, mediaKey } from "./media-file";

describe("media files", () => {
  it("shows only the types that run nothing", () => {
    expect(isInlineType("audio/ogg; codecs=opus")).toBe(true);
    expect(isInlineType("IMAGE/JPEG")).toBe(true);
    expect(isInlineType("image/svg+xml")).toBe(false);
    expect(isInlineType("text/html")).toBe(false);
    expect(isInlineType(null)).toBe(false);
  });

  it("drops the parameters of a type", () => {
    expect(baseMimeType("Audio/OGG ; codecs=opus")).toBe("audio/ogg");
    expect(baseMimeType(undefined)).toBe("");
  });

  it("keeps the files of an account and a device under one prefix", () => {
    expect(mediaKey("a", "d", "m")).toBe("media/a/d/m");
    expect(avatarKey("a", "d", "c", "v")).toBe("avatars/a/d/c/v");
  });
});
