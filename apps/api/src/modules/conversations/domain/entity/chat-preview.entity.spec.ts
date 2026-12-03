import type { StoredContent } from "@pingo/shared-types";
import { makeChat } from "@modules/conversations/test/chat.factory";
import { ChatPreview } from "./chat-preview.entity";

const lastMessage = (content: StoredContent | null) =>
  new ChatPreview(makeChat(), {
    id: "m",
    senderName: "Ana",
    fromMe: false,
    status: null,
    type: "text",
    content,
    sentAt: new Date("2025-01-01"),
    errorReason: null,
    deletedScope: null,
  }).toJSON().lastMessage;

describe("ChatPreview", () => {
  it("says which device the chat belongs to, and works with no message", () => {
    expect(
      new ChatPreview(makeChat({ deviceId: "d2" }), null).toJSON(),
    ).toMatchObject({ deviceId: "d2", jid: "ana@lid", lastMessage: null });
  });

  it("says since when the person waits, and whether it has comments", () => {
    const chat = makeChat({ lastMessageAt: new Date("2026-12-03T10:00:00Z") });
    expect(new ChatPreview(chat, null).toJSON()).toMatchObject({
      waitingSince: null,
      hasPostMessages: false,
    });
    const preview = new ChatPreview(chat, null, null, {
      waitingSince: new Date("2026-12-03T09:00:00Z"),
      hasPostMessages: true,
    });
    expect(preview.toJSON()).toMatchObject({
      waitingSince: "2026-12-03T09:00:00.000Z",
      hasPostMessages: true,
    });
    expect([preview.id, preview.lastMessageAt]).toEqual([
      chat.id,
      new Date("2026-12-03T10:00:00Z"),
    ]);
  });

  it("points to the photo, by a path that changes with it", () => {
    const chat = makeChat();
    expect(new ChatPreview(chat, null).toJSON().avatarUrl).toBeNull();
    expect(
      new ChatPreview(chat, null, "avatars/a/d/c/v1").toJSON().avatarUrl,
    ).toBe(`/media/avatars/${chat.id}?v=v1`);
  });

  it("has a short text, and no contact card", () => {
    expect(
      lastMessage({
        text: "🐧".repeat(500),
        contact: { name: "Beto", vcard: "BEGIN:VCARD" },
      }),
    ).toEqual({
      id: "m",
      senderName: "Ana",
      fromMe: false,
      status: null,
      type: "text",
      content: { text: "🐧".repeat(120), contact: { name: "Beto" } },
      sentAt: "2025-01-01T00:00:00.000Z",
      errorReason: null,
      deletedScope: null,
    });
    expect(lastMessage({ media: {} })?.content).toEqual({ media: {} });
  });

  it("keeps a content that cannot be opened as null", () => {
    expect(lastMessage(null)?.content).toBeNull();
  });
});

describe("ChatPreview of the new kinds of content", () => {
  it("keeps only the names of the cards, and what the buttons are", () => {
    expect(
      lastMessage({
        contacts: [{ name: "Bia", phones: ["5511"], vcard: "BEGIN:VCARD" }, {}],
      })?.content,
    ).toEqual({ contacts: [{ name: "Bia" }, {}] });
    expect(
      lastMessage({
        text: "Escolha",
        interactive: { kind: "buttons", buttons: [{ title: "Sim" }] },
      })?.content,
    ).toEqual({ text: "Escolha", interactive: { kind: "buttons" } });
  });
});
