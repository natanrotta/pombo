import { describe, expect, it } from "vitest";
import { OFFICIAL_MEDIA } from "@pingo/shared-types";
import { acceptOf, checkFile, formatFileSize } from "./officialFile";

const ALL = ["image", "document", "audio"] as const;

describe("checkFile", () => {
  it.each([
    ["image/png", "image", "image/png"],
    ["application/pdf", "document", "application/pdf"],
    ["audio/ogg; codecs=opus", "audio", "audio/ogg"],
    // Chrome's name for an .m4a and Firefox's for an .mp3.
    ["audio/x-m4a", "audio", "audio/mp4"],
    ["audio/mp3", "audio", "audio/mpeg"],
  ])("%s is sent as %s", (type, expected, mimeType) => {
    expect(checkFile({ name: "file", type, size: 10 }, ALL)).toEqual({
      type: expected,
      mimeType,
    });
  });

  it.each([
    ["nota.PDF", "", "document", "application/pdf"],
    [
      "planilha.v2.xlsx",
      "application/octet-stream",
      "document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ],
    ["voz.opus", "", "audio", "audio/ogg"],
    ["voz.amr", "", "audio", "audio/amr"],
  ])(
    "%s with the type %j goes by its extension",
    (name, type, as, mimeType) => {
      expect(checkFile({ name, type, size: 10 }, ALL)).toEqual({
        type: as,
        mimeType,
      });
    },
  );

  it("the extension neither beats a known type nor lets anything in", () => {
    const check = (name: string, type: string) =>
      checkFile({ name, type, size: 1 }, ALL).problem;
    expect(check("virus.pdf", "video/mp4")).toBe("type");
    expect(check("programa.exe", "")).toBe("type");
    expect(check("pdf", "")).toBe("type");
    expect(check("a.constructor", "")).toBe("type");
  });

  it("refuses what Meta would refuse", () => {
    const { maxBytes } = OFFICIAL_MEDIA.image;
    expect(
      checkFile({ name: "file", type: "video/mp4", size: 1 }, ALL).problem,
    ).toBe("type");
    expect(checkFile({ name: "file", type: "", size: 1 }, ALL).problem).toBe(
      "type",
    );
    expect(
      checkFile({ name: "file", type: "image/png", size: 0 }, ALL).problem,
    ).toBe("empty");
    expect(
      checkFile({ name: "file", type: "image/png", size: maxBytes }, ALL)
        .problem,
    ).toBe(undefined);
    expect(
      checkFile({ name: "file", type: "image/png", size: maxBytes + 1 }, ALL)
        .problem,
    ).toBe("size");
    expect(
      checkFile({ name: "file", type: "image/png", size: 1 }, ["audio"])
        .problem,
    ).toBe("type");
  });
});

it("the picker offers the accepted types, and their other names", () => {
  const accept = acceptOf(["audio"]).split(",");
  expect(accept).toEqual(
    expect.arrayContaining(["audio/mp4", "audio/x-m4a", ".amr"]),
  );
  expect(accept).not.toContain("image/jpeg");
  expect(accept).not.toContain(".png");
});

it("formats a size", () => {
  expect(formatFileSize(10)).toBe("1 KB");
  expect(formatFileSize(2048)).toBe("2 KB");
  expect(formatFileSize(1.5 * 1024 * 1024)).toBe("1.5 MB");
});
