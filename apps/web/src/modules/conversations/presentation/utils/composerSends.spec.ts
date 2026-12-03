import { describe, expect, it } from "vitest";
import type { UploadedMedia } from "@/modules/messaging";
import { composerSends } from "./composerSends";

const upload = (
  kind: UploadedMedia["kind"],
  mimeType: string,
): UploadedMedia => ({
  id: "md1",
  kind,
  mimeType,
  sizeBytes: 1024,
  fileName: "arquivo",
  usableUntil: "2026-01-02T00:00:00Z",
});

const messages = (sends: ReturnType<typeof composerSends>) =>
  sends.map(({ message }) => message);

describe("composerSends", () => {
  it("sends a text alone", () => {
    const [send] = composerSends(
      { text: "oi", media: null, localSrc: null },
      "WHATSAPP",
    );
    expect(send.message).toEqual({ type: "text", text: "oi" });
    expect(send.preview).toEqual({ type: "text", content: { text: "oi" } });
  });

  it("puts the text under an image as its caption, with the file of this browser", () => {
    const sends = composerSends(
      {
        text: "olha",
        media: upload("image", "image/png"),
        localSrc: "blob:x",
      },
      "WHATSAPP_OFFICIAL",
    );
    expect(messages(sends)).toEqual([
      { type: "image", media: { id: "md1" }, caption: "olha" },
    ]);
    expect(sends[0].localSrc).toBe("blob:x");
    expect(sends[0].preview.type).toBe("image");
  });

  it("sends the text after a file that takes no caption, and after anything on Instagram", () => {
    expect(
      messages(
        composerSends(
          {
            text: "ouve",
            media: upload("audio", "audio/mpeg"),
            localSrc: null,
          },
          "WHATSAPP",
        ),
      ),
    ).toEqual([
      { type: "audio", media: { id: "md1" } },
      { type: "text", text: "ouve" },
    ]);
    expect(
      messages(
        composerSends(
          { text: "olha", media: upload("image", "image/png"), localSrc: null },
          "INSTAGRAM",
        ),
      ),
    ).toEqual([
      { type: "image", media: { id: "md1" }, caption: undefined },
      { type: "text", text: "olha" },
    ]);
  });

  it("names a document by its file", () => {
    expect(
      messages(
        composerSends(
          {
            text: "",
            media: upload("document", "application/pdf"),
            localSrc: null,
          },
          "WHATSAPP",
        ),
      ),
    ).toEqual([
      {
        type: "document",
        media: { id: "md1" },
        fileName: "arquivo",
        caption: undefined,
      },
    ]);
  });
});
