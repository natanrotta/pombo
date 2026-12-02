import { SAMPLE_MESSAGES, type StoredContent } from "@pingo/shared-types";
import { makeChatMessage } from "@modules/conversations/test/chat.factory";
import {
  type ChatMessage,
  DELETE_FOR_EVERYONE_WINDOW_MS,
} from "./chat-message.entity";

const make = (content: StoredContent | null): ChatMessage =>
  makeChatMessage({ id: "m", chatJid: "9@lid", waMessageId: "WA", content });

describe("ChatMessage", () => {
  it.each<[string, StoredContent]>([
    ["the text", { text: "Reunião AMANHÃ" }],
    ["a file name", { media: { fileName: "Amanhã.pdf" } }],
    ["a place", { location: { latitude: 0, longitude: 0, name: "amanhã" } }],
    ["a contact", { contact: { name: "Amanhã" } }],
  ])("matches a search on %s", (_where, content) => {
    expect(make(content).matches("amanhã")).toBe(true);
    expect(make(content).matches("ontem")).toBe(false);
  });

  it("does not match, or break, when the content cannot be opened", () => {
    expect(make(null).matches("a")).toBe(false);
    expect(make(null).toJSON().content).toBeNull();
  });

  it("serializes without the device", () => {
    expect(make({ text: "oi" }).toJSON()).toEqual({
      id: "m",
      chatId: "chat-9@lid",
      chatJid: "9@lid",
      waMessageId: "WA",
      senderName: "Ana",
      fromMe: false,
      status: null,
      type: "text",
      content: { text: "oi" },
      source: null,
      sentAt: "2025-01-01T00:00:00.000Z",
      deliveredAt: null,
      readAt: null,
      playedAt: null,
      failedAt: null,
      error: null,
      editedAt: null,
      deletedAt: null,
      deletedScope: null,
      reactions: [],
      media: null,
    });
  });

  it("says where its file is", () => {
    expect(
      makeChatMessage({ media: { id: "f", status: "stored" } }).toJSON().media,
    ).toEqual({ id: "f", status: "stored" });
  });

  it("serializes its reactions", () => {
    expect(
      makeChatMessage({
        reactions: [
          {
            emoji: "👍",
            fromMe: true,
            senderName: null,
            reactedAt: new Date("2025-01-02"),
          },
        ],
      }).toJSON().reactions,
    ).toEqual([
      {
        emoji: "👍",
        fromMe: true,
        senderName: null,
        reactedAt: "2025-01-02T00:00:00.000Z",
      },
    ]);
  });

  it("serializes every step of a message we sent, and why it failed", () => {
    const error = {
      reason: "window_closed",
      code: 131047,
      details: "More than 24 hours",
      action: "choose_template",
    } as const;
    expect(
      makeChatMessage({
        chatJid: null,
        waMessageId: null,
        fromMe: true,
        status: "FAILED",
        source: "mcp",
        deliveredAt: new Date("2025-01-02"),
        readAt: new Date("2025-01-03"),
        playedAt: new Date("2025-01-04"),
        failedAt: new Date("2025-01-05"),
        error,
      }).toJSON(),
    ).toMatchObject({
      chatId: "chat-official",
      chatJid: null,
      waMessageId: null,
      status: "FAILED",
      source: "mcp",
      deliveredAt: "2025-01-02T00:00:00.000Z",
      readAt: "2025-01-03T00:00:00.000Z",
      playedAt: "2025-01-04T00:00:00.000Z",
      failedAt: "2025-01-05T00:00:00.000Z",
      error,
    });
  });
});

describe("ChatMessage with every kind of content", () => {
  it.each(SAMPLE_MESSAGES.map((sample) => [sample.key, sample] as const))(
    "%s goes on the wire as it was stored",
    (_key, sample) => {
      const json = makeChatMessage({
        type: sample.type,
        fromMe: sample.fromMe,
        content: sample.content,
        deletedAt: sample.deletedScope ? new Date("2026-01-01") : null,
        deletedScope: sample.deletedScope ?? null,
      }).toJSON();
      expect(json).toMatchObject({
        type: sample.type,
        content: sample.content,
        deletedScope: sample.deletedScope ?? null,
      });
    },
  );

  it.each([
    ["a contact card", "bia"],
    ["a button", "mudar"],
    ["an answer", "confirmar"],
    ["an address", "são paulo"],
  ])("is found by %s", (_what, term) => {
    expect(
      SAMPLE_MESSAGES.some((sample) =>
        makeChatMessage({ content: sample.content }).matches(term),
      ),
    ).toBe(true);
  });

  describe("canBeDeletedForEveryone", () => {
    const sentAt = new Date("2026-01-01T00:00:00Z");
    const at = (ms: number): Date => new Date(sentAt.getTime() + ms);

    it("takes back one of ours inside the window", () => {
      const ours = makeChatMessage({ fromMe: true, sentAt });
      expect(ours.canBeDeletedForEveryone(at(1000))).toBe(true);
      expect(
        ours.canBeDeletedForEveryone(at(DELETE_FOR_EVERYONE_WINDOW_MS)),
      ).toBe(true);
    });

    it.each([
      ["the person's", { fromMe: false }, 1000],
      ["an old one", { fromMe: true }, DELETE_FOR_EVERYONE_WINDOW_MS + 1],
      ["a deleted one", { fromMe: true, deletedAt: new Date() }, 1000],
      ["one WhatsApp never took", { fromMe: true, waMessageId: null }, 1000],
    ] as const)("refuses %s", (_, overrides, after) => {
      expect(
        makeChatMessage({ ...overrides, sentAt }).canBeDeletedForEveryone(
          at(after),
        ),
      ).toBe(false);
    });
  });
});
