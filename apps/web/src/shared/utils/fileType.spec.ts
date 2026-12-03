import { describe, expect, it } from "vitest";
import { acceptOfTypes, formatFileSize, mimeTypeOf } from "./fileType";

describe("mimeTypeOf", () => {
  it.each([
    ["a.png", "image/png", "image/png"],
    ["a.ogg", "audio/ogg; codecs=opus", "audio/ogg"],
    ["a.m4a", "audio/x-m4a", "audio/mp4"],
    ["a.gif", "", "image/gif"],
    ["a.MP4", "application/octet-stream", "video/mp4"],
    ["a.webm", "", "video/webm"],
  ])("%s (%j) is %s", (name, type, expected) => {
    expect(mimeTypeOf({ name, type })).toBe(expected);
  });

  it("knows nothing of an unknown extension, nor of an object's keys", () => {
    expect(mimeTypeOf({ name: "a.exe", type: "" })).toBe("");
    expect(mimeTypeOf({ name: "a.constructor", type: "" })).toBe("");
    expect(mimeTypeOf({ name: "a", type: "constructor" })).toBe("constructor");
  });
});

it("the picker offers the types, their other names and extensions", () => {
  const accept = acceptOfTypes(["image/webp", "audio/mp4"]).split(",");
  expect(accept).toEqual(
    expect.arrayContaining(["image/webp", ".webp", "audio/x-m4a", ".m4a"]),
  );
  expect(accept).not.toContain(".png");
});

it("formats a size", () => {
  expect(formatFileSize(10)).toBe("1 KB");
  expect(formatFileSize(2048)).toBe("2 KB");
  expect(formatFileSize(1.5 * 1024 * 1024)).toBe("1.5 MB");
});
