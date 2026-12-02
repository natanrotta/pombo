import { UPLOAD_MIME_TYPES } from "@pingo/shared-types";
import { matchesMimeType } from "./sniff-mime-type";

const bytes = (...values: (number | string)[]): Buffer =>
  Buffer.concat(
    values.map((value) =>
      typeof value === "string"
        ? Buffer.from(value, "latin1")
        : Buffer.from([value]),
    ),
  );

describe("matchesMimeType", () => {
  const files: [string, Buffer][] = [
    ["image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0)],
    ["image/png", bytes(0x89, "PNG\r\n", 0x1a, "\n")],
    ["image/webp", bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 ")],
    ["image/gif", bytes("GIF89a", 1, 0)],
    ["video/quicktime", bytes(0, 0, 0, 0x14, "ftypqt  ")],
    ["video/webm", bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f)],
    ["video/ogg", bytes("OggS", 0)],
    ["video/x-msvideo", bytes("RIFF", 0, 0, 0, 0, "AVI LIST")],
    ["audio/x-m4a", bytes(0, 0, 0, 0x1c, "ftypM4A ")],
    ["audio/wav", bytes("RIFF", 0, 0, 0, 0, "WAVEfmt ")],
    ["audio/x-wav", bytes("RIFF", 0, 0, 0, 0, "WAVEfmt ")],
    ["video/mp4", bytes(0, 0, 0, 0x18, "ftypmp42")],
    ["video/3gpp", bytes(0, 0, 0, 0x18, "ftyp3gp4")],
    ["audio/mp4", bytes(0, 0, 0, 0x18, "ftypM4A ")],
    ["audio/ogg", bytes("OggS", 0)],
    ["audio/amr", bytes("#!AMR\n")],
    ["audio/mpeg", bytes("ID3", 3, 0)],
    ["audio/aac", bytes(0xff, 0xf1, 0x50)],
    ["application/pdf", bytes("%PDF-1.7")],
    [
      "application/vnd.ms-powerpoint",
      bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1),
    ],
    [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      bytes("PK", 3, 4, 20),
    ],
    [
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      bytes("PK", 3, 4, 20),
    ],
    [
      "application/msword",
      bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1),
    ],
    [
      "application/vnd.ms-excel",
      bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1),
    ],
    [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      bytes("PK", 3, 4, 20),
    ],
    ["text/plain", bytes("hello, world\n")],
  ];

  it.each(files)("knows a %s by its first bytes", (mimeType, head) => {
    expect(matchesMimeType(head, mimeType)).toBe(true);
  });

  it("knows every type an upload may have", () => {
    const sample = new Map(files);
    for (const mimeType of UPLOAD_MIME_TYPES) {
      // Each accepted type has a signature: an empty head is refused, not let
      // through by a missing entry.
      expect(matchesMimeType(Buffer.alloc(0), mimeType)).toBe(false);
      // And a sample here: a type with no signature would refuse every file.
      expect(sample.has(mimeType), mimeType).toBe(true);
      expect(matchesMimeType(sample.get(mimeType)!, mimeType)).toBe(true);
    }
  });

  it("an older QuickTime file is known by its first atom; a WAVE is not an AVI", () => {
    expect(matchesMimeType(bytes(0, 0, 0, 8, "wide"), "video/quicktime")).toBe(
      true,
    );
    expect(
      matchesMimeType(bytes("RIFF", 0, 0, 0, 0, "WAVEfmt "), "video/x-msvideo"),
    ).toBe(false);
    expect(matchesMimeType(bytes("GIF88a"), "image/gif")).toBe(false);
  });

  it("refuses a file renamed as another type", () => {
    expect(matchesMimeType(bytes("%PDF-1.7"), "image/png")).toBe(false);
    expect(matchesMimeType(bytes("<svg>"), "image/jpeg")).toBe(false);
    expect(matchesMimeType(bytes("MZ", 0x90, 0), "text/plain")).toBe(false);
  });

  it("refuses a type it has no signature for", () => {
    expect(matchesMimeType(bytes("<svg>"), "image/svg+xml")).toBe(false);
    expect(matchesMimeType(bytes("<html>"), "text/html")).toBe(false);
  });
});
