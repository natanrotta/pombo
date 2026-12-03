import {
  chatJidField,
  ListChatMessagesDTOSchema,
  ListChatPreviewsDTOSchema,
  ListChatsDTOSchema,
  ListMessagesDTOSchema,
  MarkChatReadDTOSchema,
  SearchInboxMessagesDTOSchema,
  SearchMessagesDTOSchema,
} from "./conversation.dto";

describe("conversation DTOs", () => {
  it.each(["9@lid", "5511@s.whatsapp.net", "123-456@g.us"])(
    "accepts the chat %s",
    (jid) => {
      expect(chatJidField.parse(` ${jid} `)).toBe(jid);
    },
  );

  it.each(["", "5511", "a b@lid", "status@broadcast", "1@newsletter", "@lid"])(
    "refuses the chat %j",
    (jid) => {
      expect(chatJidField.safeParse(jid).success).toBe(false);
      expect(MarkChatReadDTOSchema.safeParse({ chatJid: jid }).success).toBe(
        false,
      );
    },
  );

  it("bounds every page, with a default", () => {
    expect(ListChatsDTOSchema.parse({})).toEqual({ limit: 50 });
    for (const limit of [0, 101, 1.5, "10"]) {
      expect(ListChatsDTOSchema.safeParse({ limit }).success).toBe(false);
    }
  });

  it("the inbox is every device, or the ones asked for, on a tab", () => {
    const deviceId = "7d1e3a52-64f2-4a2c-8d0e-0f7b6a1c2d3e";
    expect(ListChatPreviewsDTOSchema.parse({})).toEqual({
      tab: "all",
      limit: 50,
    });
    expect(
      ListChatPreviewsDTOSchema.parse({
        tab: "waiting",
        deviceIds: [deviceId],
        types: ["INSTAGRAM"],
        chatIds: [deviceId],
        cursor: "1_x",
      }),
    ).toEqual({
      tab: "waiting",
      deviceIds: [deviceId],
      types: ["INSTAGRAM"],
      chatIds: [deviceId],
      cursor: "1_x",
      limit: 50,
    });
    for (const input of [
      { deviceId },
      { chatIds: [] },
      { chatIds: ["5511999@lid"] },
      { chatIds: Array.from({ length: 101 }, () => deviceId) },
      { deviceIds: [] },
      { deviceIds: ["x"] },
      { deviceIds: Array.from({ length: 51 }, () => deviceId) },
      { types: ["TELEGRAM"] },
      { tab: "archived" },
      { accountId: deviceId },
    ]) {
      expect(ListChatPreviewsDTOSchema.safeParse(input).success).toBe(false);
    }
  });

  it("a search in the messages needs two letters", () => {
    expect(SearchInboxMessagesDTOSchema.parse({ query: " oi " })).toEqual({
      query: "oi",
      limit: 50,
    });
    expect(SearchInboxMessagesDTOSchema.safeParse({ query: "o" }).success).toBe(
      false,
    );
  });

  it("the dashboard reads a chat by its id, and never by its jid", () => {
    const chatId = "7d1e3a52-64f2-4a2c-8d0e-0f7b6a1c2d3e";
    expect(ListChatMessagesDTOSchema.parse({ chatId })).toEqual({
      chatId,
      limit: 50,
    });
    for (const input of [
      {},
      { chatId: "9@lid" },
      { chatJid: "9@lid" },
      { chatId, chatJid: "9@lid" },
      { chatId, before: "1".repeat(101) },
      { chatId, around: "1_x" },
      { chatId, limit: 101 },
    ]) {
      expect(ListChatMessagesDTOSchema.safeParse(input).success).toBe(false);
    }
  });

  it("requires what each read needs, and refuses unknown fields", () => {
    expect(ListMessagesDTOSchema.safeParse({}).success).toBe(false);
    expect(SearchMessagesDTOSchema.safeParse({ query: "a" }).success).toBe(
      false,
    );
    expect(
      ListMessagesDTOSchema.safeParse({ chatJid: "9@lid", deviceId: "x" })
        .success,
    ).toBe(false);
  });
});
