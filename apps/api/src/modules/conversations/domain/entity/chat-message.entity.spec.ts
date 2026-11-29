import type { StoredContent } from "@pingo/shared-types";
import { makeChatMessage } from "@modules/conversations/test/chat.factory";
import type { ChatMessage } from "./chat-message.entity";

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
      chatJid: "9@lid",
      waMessageId: "WA",
      senderName: "Ana",
      fromMe: false,
      status: null,
      type: "text",
      content: { text: "oi" },
      sentAt: "2025-01-01T00:00:00.000Z",
    });
  });

  it("a preview has a short text, and no contact card", () => {
    const { content } = make({
      text: "🐧".repeat(500),
      contact: { name: "Beto", vcard: "BEGIN:VCARD" },
    }).toPreview();
    expect(content).toEqual({
      text: "🐧".repeat(120),
      contact: { name: "Beto" },
    });
    expect(make(null).toPreview().content).toBeNull();
    expect(make({ media: {} }).toPreview().content).toEqual({ media: {} });
  });
});
