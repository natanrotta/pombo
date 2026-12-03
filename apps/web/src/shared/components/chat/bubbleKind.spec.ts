import { describe, expect, it } from "vitest";
import {
  INSTAGRAM_CONTEXTS,
  STORED_MESSAGE_TYPES,
  type DeviceType,
  type InstagramContext,
  type StoredContent,
  type StoredMessageType,
} from "@pingo/shared-types";
import {
  BUBBLE_KINDS,
  authorToneOf,
  formatBytes,
  formatDuration,
  mediaAspectRatio,
  phonesOfVcard,
  resolveBubbleKind,
  safeHref,
  safeMediaSrc,
  tickOf,
  type BubbleKind,
} from "./bubbleKind";

function kindOf(
  type: StoredMessageType,
  content: StoredContent | null = {},
  deletedAt: string | null = null,
  channel?: DeviceType,
) {
  return resolveBubbleKind({ type, content, deletedAt }, channel);
}

/** One representative row of every stored type, as the API returns it. */
const BY_STORED_TYPE: Record<
  StoredMessageType,
  { content: StoredContent; kind: BubbleKind }
> = {
  text: { content: { text: "Oi" }, kind: "text" },
  image: { content: { media: { mimeType: "image/jpeg" } }, kind: "image" },
  audio: { content: { media: { mimeType: "audio/ogg" } }, kind: "audio" },
  video: { content: { media: { mimeType: "video/mp4" } }, kind: "video" },
  document: {
    content: { media: { mimeType: "application/pdf", fileName: "a.pdf" } },
    kind: "document",
  },
  sticker: { content: { media: { mimeType: "image/webp" } }, kind: "sticker" },
  reaction: { content: {}, kind: "unsupported" },
  location: {
    content: { location: { latitude: -23.5, longitude: -46.6 } },
    kind: "location",
  },
  contact: { content: { contacts: [{ name: "Ana" }] }, kind: "contacts" },
  template: {
    content: { text: "Olá", template: { name: "boas_vindas" } },
    kind: "template",
  },
  interactive: {
    content: {
      text: "Escolha",
      interactive: { kind: "buttons", buttons: [{ title: "Sim" }] },
    },
    kind: "buttons",
  },
  system: { content: { text: "Número mudou" }, kind: "system" },
  unsupported: {
    content: { unsupported: { kind: "poll" } },
    kind: "unsupported",
  },
  comment: {
    content: { text: "Lindo!", instagram: { post: { mediaId: "1" } } },
    kind: "comment",
  },
  mention: {
    content: { instagram: { post: { mediaId: "1" } } },
    kind: "mention",
  },
  share: {
    content: { instagram: { post: { mediaId: "1", productType: "REELS" } } },
    kind: "share",
  },
};

/** A text with each of Instagram's contexts. */
const BY_CONTEXT: Record<InstagramContext, BubbleKind> = {
  story_mention: "story_mention",
  story_reply: "story_reply",
  share: "share",
  // The first message after an ad is drawn as its text.
  ad: "text",
};

describe("resolveBubbleKind", () => {
  it("draws a deleted message as deleted, whatever it was", () => {
    expect(kindOf("image", null, "2026-03-12T14:05:00.000Z")).toBe("deleted");
  });

  it("tells a GIF from a video or a picture, and a voice note from an audio", () => {
    expect(kindOf("video", { media: { gif: true } })).toBe("gif");
    expect(kindOf("image", { media: { gif: true } })).toBe("gif");
    expect(kindOf("video", { media: {} })).toBe("video");
    expect(kindOf("image")).toBe("image");
    expect(kindOf("audio", { media: { voice: true } })).toBe("voice");
    expect(kindOf("audio", { media: {} })).toBe("audio");
  });

  it("maps a shared contact to the contacts card", () => {
    expect(kindOf("contact", { contacts: [{ name: "Ana" }] })).toBe("contacts");
  });

  it("tells the person's choice from what was offered, and each offer apart", () => {
    expect(
      kindOf("interactive", { reply: { kind: "button", title: "Sim" } }),
    ).toBe("reply");
    const offer = (kind: NonNullable<StoredContent["interactive"]>["kind"]) =>
      kindOf("interactive", { text: "Escolha", interactive: { kind } });
    expect(offer("list")).toBe("list");
    expect(offer("cta_url")).toBe("cta_url");
    expect(offer("buttons")).toBe("buttons");
    expect(offer("quick_replies")).toBe("buttons");
    expect(offer("button_template")).toBe("buttons");
    // An offer with nothing to show is not drawn as an empty bubble.
    expect(kindOf("interactive", { interactive: { kind: "list" } })).toBe(
      "unsupported",
    );
  });

  it("reads Instagram's types and the context of a text", () => {
    expect(kindOf("comment")).toBe("comment");
    expect(kindOf("mention")).toBe("mention");
    expect(kindOf("share")).toBe("share");
    expect(kindOf("text", { instagram: { context: "story_reply" } })).toBe(
      "story_reply",
    );
    expect(kindOf("text", { instagram: { context: "story_mention" } })).toBe(
      "story_mention",
    );
    expect(kindOf("text", { instagram: { context: "share" } })).toBe("share");
    expect(
      kindOf("text", { text: "Vi o anúncio", instagram: { context: "ad" } }),
    ).toBe("text");
  });

  it("keeps the kinds that map to themselves, and treats a stray reaction as unsupported", () => {
    for (const type of [
      "document",
      "sticker",
      "template",
      "unsupported",
    ] as const) {
      expect(kindOf(type)).toBe(type);
    }
    expect(
      kindOf("location", { location: { latitude: 0, longitude: 0 } }),
    ).toBe("location");
    expect(kindOf("system", { text: "Número mudou" })).toBe("system");
    // Without what they draw: their text, or unsupported.
    expect(kindOf("location", { text: "Aqui" })).toBe("text");
    expect(kindOf("location")).toBe("unsupported");
    expect(kindOf("system")).toBe("unsupported");
    expect(kindOf("reaction")).toBe("unsupported");
  });

  it.each(STORED_MESSAGE_TYPES.map((type) => [type]))(
    "resolves a stored %s to a kind it can draw",
    (type) => {
      const { content, kind } = BY_STORED_TYPE[type];
      expect(kindOf(type, content)).toBe(kind);
      expect(BUBBLE_KINDS).toContain(kind);
    },
  );

  it.each(INSTAGRAM_CONTEXTS.map((context) => [context]))(
    "resolves a text with the %s context",
    (context) => {
      expect(
        kindOf(
          "text",
          { text: "Oi", instagram: { context } },
          null,
          "INSTAGRAM",
        ),
      ).toBe(BY_CONTEXT[context]);
    },
  );

  it("tells Instagram's heart from the same emoji on WhatsApp", () => {
    const heart = { text: "\u2764\ufe0f" };
    expect(kindOf("text", heart, null, "INSTAGRAM")).toBe("heart");
    expect(kindOf("text", { text: "\u2764" }, null, "INSTAGRAM")).toBe("heart");
    // Without the channel, Instagram's own context is enough.
    expect(
      kindOf("text", { ...heart, instagram: { context: "story_reply" } }),
    ).toBe("heart");
    expect(kindOf("text", heart, null, "WHATSAPP")).toBe("text");
    expect(kindOf("text", heart, null, "WHATSAPP_OFFICIAL")).toBe("text");
    expect(kindOf("text", heart)).toBe("text");
    // A heart with more to say is a text.
    expect(
      kindOf("text", { text: "\u2764\ufe0f obrigada" }, null, "INSTAGRAM"),
    ).toBe("text");
  });

  it("draws a degraded or unknown row as something, never as nothing", () => {
    // Content that cannot be read.
    expect(kindOf("text", null)).toBe("unsupported");
    // A click-to-WhatsApp referral is drawn as its text.
    expect(
      kindOf("text", {
        text: "Quero saber mais",
        referral: { sourceType: "ad", headline: "Pilates" },
      }),
    ).toBe("text");
    // A type newer than this build: its text, or unsupported.
    const unknown = "poll" as StoredMessageType;
    expect(kindOf(unknown, { text: "Qual dia?" })).toBe("text");
    expect(kindOf(unknown, {})).toBe("unsupported");
    // An interactive whose kind is gone still offers its buttons.
    expect(kindOf("interactive", { text: "Escolha" })).toBe("buttons");
  });
});

describe("tickOf", () => {
  it("gives a received message no tick", () => {
    expect(tickOf("READ", false)).toBeNull();
    expect(tickOf(null, true)).toBeNull();
  });

  it("maps every status of ours to its tick", () => {
    expect(tickOf("PENDING", true)).toBe("pending");
    expect(tickOf("SENDING", true)).toBe("pending");
    expect(tickOf("UNCERTAIN", true)).toBe("pending");
    expect(tickOf("SERVER_ACK", true)).toBe("sent");
    expect(tickOf("DELIVERY_ACK", true)).toBe("delivered");
    expect(tickOf("READ", true)).toBe("read");
    expect(tickOf("PLAYED", true)).toBe("played");
    expect(tickOf("FAILED", true)).toBe("failed");
  });
});

describe("the formatters", () => {
  it("writes a length as m:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(14)).toBe("0:14");
    expect(formatDuration(75.4)).toBe("1:15");
    expect(formatDuration(undefined)).toBeNull();
    expect(formatDuration(-1)).toBeNull();
  });

  it("writes a size in the reader's language", () => {
    expect(formatBytes(512, "pt-BR")).toBe("512 B");
    expect(formatBytes(248_000, "pt-BR")).toBe("242 KB");
    expect(formatBytes(1_258_291, "pt-BR")).toBe("1,2 MB");
    expect(formatBytes(1_258_291, "en")).toBe("1.2 MB");
    expect(formatBytes(undefined, "pt-BR")).toBeNull();
  });

  it("gives the same name the same color", () => {
    expect(authorToneOf("Bruno Lima")).toBe(authorToneOf("Bruno Lima"));
    expect(authorToneOf("Bruno Lima")).toMatch(/^chat\.author\.[1-4]$/);
  });
});

describe("safeMediaSrc", () => {
  it("lets an app path, an http(s) URL and a blob through, nothing else", () => {
    expect(safeMediaSrc("/api/media/1")).toBe("/api/media/1");
    expect(safeMediaSrc("https://cdn.example.com/a.jpg")).toBe(
      "https://cdn.example.com/a.jpg",
    );
    expect(safeMediaSrc("blob:http://localhost/abc")).toBe(
      "blob:http://localhost/abc",
    );
    expect(safeMediaSrc("javascript:alert(1)")).toBeUndefined();
    expect(safeMediaSrc("data:image/svg+xml,<svg/>")).toBeUndefined();
    expect(safeMediaSrc("//evil.example/a.jpg")).toBeUndefined();
    expect(safeMediaSrc("relative/a.jpg")).toBeUndefined();
    expect(safeMediaSrc(undefined)).toBeUndefined();
  });
});

describe("phonesOfVcard", () => {
  it("reads every TEL line, with or without parameters", () => {
    const vcard = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      "FN:Ana",
      "item1.TEL;waid=5511988887777:+55 11 98888-7777",
      "TEL;TYPE=WORK:+55 11 3333-4444",
      "TEL;VALUE=uri:tel:+1-555-0100",
      "END:VCARD",
    ].join("\r\n");
    expect(phonesOfVcard(vcard)).toEqual([
      "+55 11 98888-7777",
      "+55 11 3333-4444",
      "+1-555-0100",
    ]);
    expect(phonesOfVcard("BEGIN:VCARD\nFN:Ana\nEND:VCARD")).toEqual([]);
    expect(phonesOfVcard(undefined)).toEqual([]);
  });
});

describe("safeHref", () => {
  it("opens only http and https links", () => {
    expect(safeHref("https://example.com/a")).toBe("https://example.com/a");
    expect(safeHref("http://example.com/")).toBe("http://example.com/");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("data:text/html,hi")).toBeNull();
    expect(safeHref("not a url")).toBeNull();
    expect(safeHref(undefined)).toBeNull();
  });
});

describe("mediaAspectRatio", () => {
  it("keeps the shape the channel told", () => {
    // 1080×720 at 232px wide: 154.67px tall.
    expect(mediaAspectRatio({ width: 1080, height: 720 })).toBeCloseTo(1.5, 3);
  });

  it("caps a tall picture and a wide strip", () => {
    expect(mediaAspectRatio({ width: 720, height: 1280 })).toBeCloseTo(
      232 / 320,
      3,
    );
    expect(mediaAspectRatio({ width: 2000, height: 200 })).toBeCloseTo(
      232 / 120,
      3,
    );
  });

  it("falls back to the prototype's tile without a size", () => {
    const tile = 232 / 150;
    expect(mediaAspectRatio(undefined)).toBeCloseTo(tile, 3);
    expect(mediaAspectRatio({ width: 0, height: 100 })).toBeCloseTo(tile, 3);
    expect(mediaAspectRatio({ width: 640 })).toBeCloseTo(tile, 3);
  });
});
