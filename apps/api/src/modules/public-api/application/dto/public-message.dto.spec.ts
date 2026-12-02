import {
  DeleteMessageQuerySchema,
  ListChatMessagesPublicDTOSchema,
  MarkChatReadPublicDTOSchema,
  ReactPublicDTOSchema,
  SearchMessagesPublicDTOSchema,
  SendPublicMessageDTOSchema,
} from "./public-message.dto";

const CHAT = "3f1c2f0e-0000-4000-8000-0000000000c1";
const UPLOAD = "3f1c2f0e-0000-4000-8000-0000000000a1";

describe("SendPublicMessageDTOSchema", () => {
  const parse = (body: unknown) => SendPublicMessageDTOSchema.safeParse(body);
  const text = { type: "text", text: "oi" };

  it.each([
    { chatId: CHAT },
    { chatJid: "5511999990000@s.whatsapp.net" },
    { chatJid: "ana@lid" },
    { phone: "+5511999990000" },
  ])("sends to %j", (to) => {
    expect(parse({ to, message: text }).success).toBe(true);
  });

  it.each([
    {},
    { phone: "011999" },
    { chatId: "not-a-uuid" },
    { chatJid: "ana@example.com" },
    { chatId: CHAT, phone: "5511999990000" },
  ])("refuses the recipient %j", (to) => {
    expect(parse({ to, message: text }).success).toBe(false);
  });

  it.each([
    { type: "image", media: { id: UPLOAD }, caption: "foto" },
    { type: "audio", media: { url: "https://e.com/a.ogg" } },
    { type: "video", media: { id: UPLOAD } },
    { type: "document", media: { id: UPLOAD }, fileName: "a.pdf" },
    { type: "sticker", media: { id: UPLOAD } },
    { type: "gif", media: { id: UPLOAD }, caption: "haha" },
    {
      type: "location",
      location: { latitude: -23.5, longitude: -46.6, name: "Loja" },
    },
    {
      type: "contacts",
      contacts: [{ name: "Ana", phones: ["+55 (11) 99999-0000"] }],
    },
    {
      type: "template",
      templateId: CHAT,
      variables: { "body.1": "Ana" },
      headerMedia: { id: UPLOAD },
    },
    {
      type: "buttons",
      text: "Confirma?",
      footer: "Pingo",
      buttons: [{ id: "yes", title: "Sim" }],
    },
    {
      type: "list",
      text: "Qual?",
      buttonText: "Ver",
      sections: [{ title: "A", rows: [{ id: "1", title: "Um" }] }],
    },
    {
      type: "cta_url",
      text: "Seu pedido",
      buttonText: "Acompanhar",
      url: "https://e.com/p",
    },
    { type: "heart" },
    {
      type: "buttons",
      text: "Qual?",
      // Instagram's quick replies: each channel checks its own limit.
      buttons: Array.from({ length: 13 }, (_, index) => ({
        id: `b${index}`,
        title: `Opção ${index}`,
      })),
    },
  ])("takes a $type", (message) => {
    expect(parse({ to: { chatId: CHAT }, message }).success).toBe(true);
  });

  it.each([
    { type: "text", text: "" },
    { type: "text", text: "x".repeat(4097) },
    { type: "image", media: {} },
    { type: "image", media: { id: UPLOAD, url: "https://e.com/a" } },
    { type: "image", media: { url: "ftp://e.com/a.png" } },
    { type: "image", media: { url: "file:///etc/passwd" } },
    { type: "poll", media: { id: UPLOAD } },
    { type: "sticker", media: { id: UPLOAD }, caption: "no caption" },
    { type: "location", location: { latitude: 91, longitude: 0 } },
    { type: "contacts", contacts: [] },
    { type: "contacts", contacts: [{ name: "Ana", phones: ["12"] }] },
    { type: "template", templateId: CHAT, variables: { "body.1": "\ud83d" } },
    { type: "buttons", text: "Sim?", buttons: [] },
    { type: "buttons", buttons: [{ id: "y", title: "Sim" }] },
    {
      type: "buttons",
      text: "Qual?",
      buttons: Array.from({ length: 14 }, (_, index) => ({
        id: `b${index}`,
        title: `Opção ${index}`,
      })),
    },
    { type: "heart", text: "oi" },
    { type: "list", text: "Qual?", buttonText: "Ver", sections: [] },
    {
      type: "cta_url",
      text: "Pedido",
      buttonText: "Ver",
      url: "http://e.com/p",
    },
  ])("refuses the message %j", (message) => {
    expect(parse({ to: { chatId: CHAT }, message }).success).toBe(false);
  });

  it("refuses a field it does not know", () => {
    expect(parse({ to: { chatId: CHAT }, message: text, x: 1 }).success).toBe(
      false,
    );
  });

  it("a template has no variables by default", () => {
    const parsed = SendPublicMessageDTOSchema.parse({
      to: { chatId: CHAT },
      message: { type: "template", templateId: CHAT },
    });
    expect(parsed.message).toEqual({
      type: "template",
      templateId: CHAT,
      variables: {},
    });
  });
});

describe("the other public bodies", () => {
  it("a reaction is an emoji, or nothing to take it back", () => {
    expect(ReactPublicDTOSchema.safeParse({ emoji: "👍" }).success).toBe(true);
    expect(ReactPublicDTOSchema.safeParse({ emoji: "" }).success).toBe(true);
    expect(ReactPublicDTOSchema.safeParse({}).success).toBe(false);
  });

  it("deletes for me unless asked otherwise", () => {
    expect(DeleteMessageQuerySchema.parse({})).toEqual({ for: "me" });
    expect(DeleteMessageQuerySchema.parse({ for: "everyone" })).toEqual({
      for: "everyone",
    });
    expect(DeleteMessageQuerySchema.safeParse({ for: "all" }).success).toBe(
      false,
    );
  });

  it("names a chat by its id or its jid", () => {
    expect(
      MarkChatReadPublicDTOSchema.safeParse({ chatId: CHAT }).success,
    ).toBe(true);
    expect(
      MarkChatReadPublicDTOSchema.safeParse({ chatJid: "ana@lid" }).success,
    ).toBe(true);
    expect(MarkChatReadPublicDTOSchema.safeParse({}).success).toBe(false);
    expect(
      ListChatMessagesPublicDTOSchema.safeParse({ chatId: CHAT }).success,
    ).toBe(true);
    expect(
      ListChatMessagesPublicDTOSchema.safeParse({ chatJid: "ana@lid" }).success,
    ).toBe(true);
  });

  it("searches in a chat by one name, not both", () => {
    expect(
      SearchMessagesPublicDTOSchema.safeParse({ query: "oi", chatId: CHAT })
        .success,
    ).toBe(true);
    expect(
      SearchMessagesPublicDTOSchema.safeParse({
        query: "oi",
        chatId: CHAT,
        chatJid: "ana@lid",
      }).success,
    ).toBe(false);
  });
});

describe("shared contacts", () => {
  it("keeps a phone as its digits", () => {
    const parsed = SendPublicMessageDTOSchema.parse({
      to: { chatId: "3f1c2f0e-0000-4000-8000-000000000001" },
      message: {
        type: "contacts",
        contacts: [{ name: "Ana", phones: ["+55 (11) 99999-0000"] }],
      },
    });
    expect(parsed.message).toEqual({
      type: "contacts",
      contacts: [{ name: "Ana", phones: ["5511999990000"] }],
    });
  });
});
