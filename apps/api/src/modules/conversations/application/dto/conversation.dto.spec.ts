import {
  chatJidField,
  ListChatsDTOSchema,
  ListMessagesDTOSchema,
  MarkChatReadDTOSchema,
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
