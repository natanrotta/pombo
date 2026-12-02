import { isPicture } from "./instagram-preview";

describe("isPicture", () => {
  it.each([
    ["image/jpeg", true],
    ["image/webp; charset=binary", true],
    ["application/octet-stream", true],
    ["video/mp4", false],
    ["audio/mpeg", false],
    ["text/html", false],
  ])("%s → %s", (mimeType, expected) => {
    expect(isPicture(mimeType)).toBe(expected);
  });
});
