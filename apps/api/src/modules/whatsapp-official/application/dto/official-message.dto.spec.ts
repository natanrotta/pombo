import type { z } from "zod";
import type { SendOfficialMessageRequestDTO } from "@pingo/shared-types";
import {
  MarkOfficialChatReadDTOSchema,
  SendOfficialMessageDTOSchema,
} from "./official-message.dto";

const ID = "3f1d6c1e-8a55-4c58-9b6e-0d1f6f2f7a10";
const to = { phone: "5511988887777" };
const text = { type: "text", text: "oi" };
/** As `POST /media` answers: Meta's id and its signature for the device. */
const SIGNATURE = "a".repeat(64);
const media = { mediaId: `900.${SIGNATURE}` };

const parse = (body: object) =>
  SendOfficialMessageDTOSchema.safeParse({ to, message: text, ...body });
const accepts = (body: object): boolean => parse(body).success;

describe("SendOfficialMessageDTOSchema", () => {
  it.each([
    ["text", text],
    ["image", { type: "image", media, caption: "Olha" }],
    ["image without a caption", { type: "image", media }],
    ["audio", { type: "audio", media: { url: "https://x.test/a.ogg" } }],
    ["document", { type: "document", media, fileName: "a.pdf", caption: "A" }],
    ["video", { type: "video", media, caption: "Olha" }],
    ["sticker", { type: "sticker", media: { url: "https://x.test/a.webp" } }],
    [
      "location",
      {
        type: "location",
        location: { latitude: -23.5, longitude: -46.6, name: "Loja" },
      },
    ],
    [
      "contact cards",
      {
        type: "contacts",
        contacts: [{ name: "Ana", phones: ["5511988887777"] }],
      },
    ],
    [
      "buttons",
      {
        type: "buttons",
        text: "Confirma?",
        header: "Agenda",
        footer: "Pingo",
        buttons: [
          { id: "yes", title: "Sim" },
          { id: "no", title: "Não" },
        ],
      },
    ],
    [
      "a list",
      {
        type: "list",
        text: "Qual?",
        buttonText: "Ver",
        sections: [
          { title: "A", rows: [{ id: "1", title: "Um", description: "1" }] },
        ],
      },
    ],
    [
      "a link button",
      {
        type: "cta_url",
        text: "Seu pedido",
        buttonText: "Acompanhar",
        url: "https://x.test/p",
      },
    ],
    ["a reaction", { type: "reaction", messageId: ID, emoji: "👍" }],
    ["a reaction taken back", { type: "reaction", messageId: ID, emoji: "" }],
    ["template", { type: "template", templateId: ID, variables: {} }],
    [
      "template with a file",
      {
        type: "template",
        templateId: ID,
        variables: { "body.1": "Ana" },
        headerMedia: media,
      },
    ],
  ])("accepts %s as it is", (_name, message) => {
    const body = { to: { chatId: ID }, message, replyToMessageId: ID };
    expect(SendOfficialMessageDTOSchema.parse(body)).toEqual(body);
  });

  describe("who it goes to", () => {
    it("only the digits of a phone count", () => {
      expect(parse({ to: { phone: "+55 (11) 98888-7777" } }).data?.to).toEqual({
        phone: "5511988887777",
      });
    });

    it.each([
      [{ phone: "12345678" }, true],
      [{ phone: "1234567" }, false],
      [{ phone: "1".repeat(15) }, true],
      [{ phone: "1".repeat(16) }, false],
      [{ phone: `12345678${" ".repeat(33)}` }, false],
      [{ phone: "somebody" }, false],
      [{ phone: 5511988887777 }, false],
      [{ chatId: ID }, true],
      [{ chatId: "chat-1" }, false],
      [{ chatId: ID, phone: "5511988887777" }, false],
      [{ bsuid: "BR.1" }, false],
      [{}, false],
      [undefined, false],
    ])("%j: %s", (recipient, isOk) => {
      expect(accepts({ to: recipient })).toBe(isOk);
    });
  });

  describe("files", () => {
    it.each([
      [{ mediaId: `${"1".repeat(40)}.${SIGNATURE}` }, true],
      [{ mediaId: `${"1".repeat(41)}.${SIGNATURE}` }, false],
      [{ mediaId: "900" }, false],
      [{ mediaId: `900.${SIGNATURE.slice(1)}` }, false],
      [{ mediaId: `900.${"A".repeat(64)}` }, false],
      [{ mediaId: "" }, false],
      [{ mediaId: `900/../me.${SIGNATURE}` }, false],
      [{ url: "https://x.test/a.png" }, true],
      [{ url: "HTTPS://x.test/a.png" }, true],
      [{ url: "http://x.test/a.png" }, false],
      [{ url: "file:///etc/passwd" }, false],
      [{ url: "not a url" }, false],
      [{ url: `https://x.test/${"a".repeat(2048)}` }, false],
      [{ url: "https://x.test/a.png", ...media }, false],
      [{}, false],
      [undefined, false],
    ])("%j: %s", (source, isOk) => {
      expect(accepts({ message: { type: "image", media: source } })).toBe(isOk);
    });

    it("the same for the header of a template", () => {
      const template = { type: "template", templateId: ID, variables: {} };
      expect(
        accepts({
          message: { ...template, headerMedia: { url: "http://x.test/a" } },
        }),
      ).toBe(false);
    });
  });

  describe("limits", () => {
    const image = { type: "image", media };
    const document = { type: "document", media, fileName: "a.pdf" };
    const template = { type: "template", templateId: ID, variables: {} };

    it.each<[string, object, boolean]>([
      ["the longest text", { ...text, text: "x".repeat(4096) }, true],
      ["a longer text", { ...text, text: "x".repeat(4097) }, false],
      ["a blank text", { ...text, text: "  \n" }, false],
      ["no text", { type: "text" }, false],
      ["the longest caption", { ...image, caption: "x".repeat(1024) }, true],
      ["a longer caption", { ...image, caption: "x".repeat(1025) }, false],
      ["a blank caption", { ...image, caption: " " }, false],
      ["no file", { type: "audio" }, false],
      ["the longest name", { ...document, fileName: "x".repeat(240) }, true],
      ["a longer name", { ...document, fileName: "x".repeat(241) }, false],
      ["no name", { ...document, fileName: undefined }, false],
      [
        "the longest value",
        { ...template, variables: { "body.1": "x".repeat(1024) } },
        true,
      ],
      [
        "a longer value",
        { ...template, variables: { "body.1": "x".repeat(1025) } },
        false,
      ],
      [
        "a longer name of a value",
        { ...template, variables: { ["x".repeat(101)]: "x" } },
        false,
      ],
      ["a number", { ...template, variables: { "body.1": 1 } }, false],
      ["no values", { ...template, variables: undefined }, false],
      ["not our id", { ...template, templateId: "1689556908129832" }, false],
      ["a type that cannot be sent", { type: "poll", media }, false],
      ["a gif, which Meta does not have", { type: "gif", media }, false],
      [
        "a caption in a sticker",
        { type: "sticker", media, caption: "x" },
        false,
      ],
      [
        "a reaction to a message that is not ours",
        { type: "reaction", messageId: "wamid.1", emoji: "👍" },
        false,
      ],
      [
        "a reaction without its emoji",
        { type: "reaction", messageId: ID },
        false,
      ],
      [
        "four buttons",
        {
          type: "buttons",
          text: "Qual?",
          buttons: ["a", "b", "c", "d"].map((id) => ({ id, title: id })),
        },
        false,
      ],
      [
        "a link button over http",
        {
          type: "cta_url",
          text: "Pedido",
          buttonText: "Ver",
          url: "http://x.test/p",
        },
        false,
      ],
      [
        "a list of 11 options",
        {
          type: "list",
          text: "Qual?",
          buttonText: "Ver",
          sections: [
            {
              title: "A",
              rows: Array.from({ length: 11 }, (_, index) => ({
                id: String(index),
                title: "T",
              })),
            },
          ],
        },
        false,
      ],
      ["no type", { text: "oi" }, false],
    ])("%s", (_name, message, isOk) => {
      expect(accepts({ message })).toBe(isOk);
    });
  });

  it("removes the spaces around a text", () => {
    expect(
      parse({ message: { type: "text", text: "  oi \n" } }).data?.message,
    ).toEqual(text);
  });

  it.each([
    ["in the body", { source: "dashboard" }],
    ["the tenant", { accountId: "account-2" }],
    ["in the message", { message: { ...text, caption: "x" } }],
    [
      "a caption in an audio",
      { message: { type: "audio", media, caption: "x" } },
    ],
    ["an id that is not ours", { replyToMessageId: "wamid.1" }],
  ])("refuses anything else: %s", (_name, body) => {
    expect(accepts(body)).toBe(false);
  });
});

describe("MarkOfficialChatReadDTOSchema", () => {
  it.each([
    [{ chatId: ID }, true],
    [{ chatId: "chat-1" }, false],
    [{}, false],
    [{ chatId: ID, until: 1 }, false],
  ])("%j: %s", (body, isOk) => {
    expect(MarkOfficialChatReadDTOSchema.safeParse(body).success).toBe(isOk);
  });
});

describe("official message DTOs ↔ @pingo/shared-types", () => {
  it("accept exactly the bodies the shared contract declares", () => {
    // Type-level — enforced by `yarn type-check`.
    expectTypeOf<
      z.input<typeof SendOfficialMessageDTOSchema>
    >().toEqualTypeOf<SendOfficialMessageRequestDTO>();
  });
});
