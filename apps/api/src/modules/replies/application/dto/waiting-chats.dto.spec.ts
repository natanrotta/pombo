import {
  DismissWaitingChatDTOSchema,
  ListWaitingChatsDTOSchema,
  MAX_WAITING_CHATS,
} from "./waiting-chats.dto";

describe("ListWaitingChatsDTOSchema", () => {
  it("returns ten chats by default, and never too many", () => {
    const parse = (limit?: number) =>
      ListWaitingChatsDTOSchema.safeParse({ limit });
    expect(parse().data).toEqual({ limit: 10 });
    expect(parse(MAX_WAITING_CHATS).success).toBe(true);
    for (const limit of [0, MAX_WAITING_CHATS + 1, 1.5]) {
      expect(parse(limit).success).toBe(false);
    }
  });
});

describe("DismissWaitingChatDTOSchema", () => {
  const lastMessageId = "3f1c2f0e-0000-4000-8000-000000000009";

  it("accepts a person, a group or the id of an official chat", () => {
    for (const chatJid of [
      "1@lid",
      "1@s.whatsapp.net",
      "1@g.us",
      lastMessageId,
    ]) {
      const body = { chatJid, lastMessageId };
      expect(DismissWaitingChatDTOSchema.parse(body)).toEqual(body);
    }
  });

  it("requires the message that was read, so a newer one is never lost", () => {
    for (const body of [
      { chatJid: "1@lid" },
      { chatJid: "1@lid", lastMessageId: "x" },
      { chatJid: "1", lastMessageId },
    ]) {
      expect(DismissWaitingChatDTOSchema.safeParse(body).success).toBe(false);
    }
  });
});
