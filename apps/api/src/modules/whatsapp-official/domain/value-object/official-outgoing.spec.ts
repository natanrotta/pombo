import { OFFICIAL_MEDIA } from "@pingo/shared-types";
import {
  mediaIdOf,
  mediaTypeOf,
  type PlainContent,
  storedTypeOf,
  toMetaMedia,
  toOutgoing,
  toReactionOutgoing,
  toStoredContent,
} from "./official-outgoing";

describe("official outgoing messages", () => {
  it.each([
    [{ mediaId: "900" }, { id: "900" }],
    [{ url: "https://x.test/a.png" }, { link: "https://x.test/a.png" }],
  ])("a file is %j", (media, expected) => {
    expect(toMetaMedia(media)).toEqual(expected);
  });

  describe("each type, for Meta and for the chat", () => {
    const media = { mediaId: "900" };

    it("text", () => {
      const message = { type: "text", text: "oi" } as const;
      expect(toOutgoing(message)).toEqual({
        type: "text",
        text: { body: "oi", preview_url: true },
      });
      expect(toStoredContent(message)).toEqual({ text: "oi" });
    });

    it("image", () => {
      const message = { type: "image", media } as const;
      expect(toOutgoing(message)).toEqual({
        type: "image",
        image: { id: "900" },
      });
      expect(toStoredContent(message)).toEqual({ media: {} });
      expect(toOutgoing({ ...message, caption: "Olha" })).toEqual({
        type: "image",
        image: { id: "900", caption: "Olha" },
      });
      expect(toStoredContent({ ...message, caption: "Olha" })).toEqual({
        media: {},
        text: "Olha",
      });
    });

    it("audio", () => {
      const message = {
        type: "audio",
        media: { url: "https://x.test/a.ogg" },
      } as const;
      expect(toOutgoing(message)).toEqual({
        type: "audio",
        audio: { link: "https://x.test/a.ogg" },
      });
      expect(toStoredContent(message)).toEqual({ media: {} });
    });

    it("document", () => {
      const message = {
        type: "document",
        media,
        fileName: "nota.pdf",
      } as const;
      expect(toOutgoing(message)).toEqual({
        type: "document",
        document: { id: "900", filename: "nota.pdf" },
      });
      expect(toStoredContent(message)).toEqual({
        media: { fileName: "nota.pdf" },
      });
      expect(toOutgoing({ ...message, caption: "A nota" })).toEqual({
        type: "document",
        document: { id: "900", filename: "nota.pdf", caption: "A nota" },
      });
      expect(toStoredContent({ ...message, caption: "A nota" })).toEqual({
        media: { fileName: "nota.pdf" },
        text: "A nota",
      });
    });
  });

  // The bodies of Meta's Cloud API documentation (`/messages`), without
  // `messaging_product`, `recipient_type`, `to` and the reference, which the
  // client adds to every one.
  describe("the rest of the types, exactly as Meta documents them", () => {
    const media = { mediaId: "900" };

    it.each<[string, PlainContent, object, object]>([
      [
        "a video with a caption",
        { type: "video", media, caption: "Olha" },
        { type: "video", video: { id: "900", caption: "Olha" } },
        { media: {}, text: "Olha" },
      ],
      [
        "a video from a URL",
        { type: "video", media: { url: "https://x.test/a.mp4" } },
        { type: "video", video: { link: "https://x.test/a.mp4" } },
        { media: {} },
      ],
      [
        "a sticker",
        { type: "sticker", media },
        { type: "sticker", sticker: { id: "900" } },
        { media: {} },
      ],
      [
        "a location",
        {
          type: "location",
          location: {
            latitude: -23.5,
            longitude: -46.6,
            name: "Loja",
            address: "Rua 1",
          },
        },
        {
          type: "location",
          location: {
            latitude: -23.5,
            longitude: -46.6,
            name: "Loja",
            address: "Rua 1",
          },
        },
        {
          location: {
            latitude: -23.5,
            longitude: -46.6,
            name: "Loja",
            address: "Rua 1",
          },
        },
      ],
      [
        "a location with only its point",
        { type: "location", location: { latitude: 0, longitude: 0 } },
        { type: "location", location: { latitude: 0, longitude: 0 } },
        { location: { latitude: 0, longitude: 0 } },
      ],
      [
        "contact cards",
        {
          type: "contacts",
          contacts: [
            { name: "Ana Souza", phones: ["5511988887777", "5511977776666"] },
            { name: "Caio" },
            { name: "Bia", phones: [] },
          ],
        },
        {
          type: "contacts",
          contacts: [
            {
              name: { formatted_name: "Ana Souza", first_name: "Ana Souza" },
              phones: [
                {
                  phone: "+5511988887777",
                  wa_id: "5511988887777",
                  type: "CELL",
                },
                {
                  phone: "+5511977776666",
                  wa_id: "5511977776666",
                  type: "CELL",
                },
              ],
            },
            { name: { formatted_name: "Caio", first_name: "Caio" } },
            { name: { formatted_name: "Bia", first_name: "Bia" } },
          ],
        },
        {
          contacts: [
            { name: "Ana Souza", phones: ["5511988887777", "5511977776666"] },
            { name: "Caio" },
            { name: "Bia" },
          ],
        },
      ],
      [
        "reply buttons",
        {
          type: "buttons",
          text: "Confirma o horário?",
          header: "Agenda",
          footer: "Pingo",
          buttons: [
            { id: "yes", title: "Confirmar" },
            { id: "no", title: "Mudar" },
          ],
        },
        {
          type: "interactive",
          interactive: {
            type: "button",
            header: { type: "text", text: "Agenda" },
            body: { text: "Confirma o horário?" },
            footer: { text: "Pingo" },
            action: {
              buttons: [
                { type: "reply", reply: { id: "yes", title: "Confirmar" } },
                { type: "reply", reply: { id: "no", title: "Mudar" } },
              ],
            },
          },
        },
        {
          text: "Confirma o horário?",
          interactive: {
            kind: "buttons",
            header: "Agenda",
            footer: "Pingo",
            buttons: [
              { id: "yes", title: "Confirmar" },
              { id: "no", title: "Mudar" },
            ],
          },
        },
      ],
      [
        "buttons without a header or a footer",
        {
          type: "buttons",
          text: "Sim?",
          buttons: [{ id: "y", title: "Sim" }],
        },
        {
          type: "interactive",
          interactive: {
            type: "button",
            body: { text: "Sim?" },
            action: {
              buttons: [{ type: "reply", reply: { id: "y", title: "Sim" } }],
            },
          },
        },
        {
          text: "Sim?",
          interactive: {
            kind: "buttons",
            buttons: [{ id: "y", title: "Sim" }],
          },
        },
      ],
      [
        "a list",
        {
          type: "list",
          text: "Qual serviço?",
          footer: "Pingo",
          buttonText: "Ver serviços",
          sections: [
            {
              title: "Cabelo",
              rows: [
                { id: "cut", title: "Corte", description: "40 min" },
                { id: "color", title: "Coloração" },
              ],
            },
            { title: "Unhas", rows: [{ id: "nails", title: "Manicure" }] },
          ],
        },
        {
          type: "interactive",
          interactive: {
            type: "list",
            body: { text: "Qual serviço?" },
            footer: { text: "Pingo" },
            action: {
              button: "Ver serviços",
              sections: [
                {
                  title: "Cabelo",
                  rows: [
                    { id: "cut", title: "Corte", description: "40 min" },
                    { id: "color", title: "Coloração" },
                  ],
                },
                { title: "Unhas", rows: [{ id: "nails", title: "Manicure" }] },
              ],
            },
          },
        },
        {
          text: "Qual serviço?",
          interactive: {
            kind: "list",
            footer: "Pingo",
            list: {
              button: "Ver serviços",
              sections: [
                {
                  title: "Cabelo",
                  rows: [
                    { id: "cut", title: "Corte", description: "40 min" },
                    { id: "color", title: "Coloração" },
                  ],
                },
                { title: "Unhas", rows: [{ id: "nails", title: "Manicure" }] },
              ],
            },
          },
        },
      ],
      [
        "a link button",
        {
          type: "cta_url",
          text: "Seu pedido saiu.",
          header: "Pedido 42",
          buttonText: "Acompanhar",
          url: "https://x.test/pedido",
        },
        {
          type: "interactive",
          interactive: {
            type: "cta_url",
            header: { type: "text", text: "Pedido 42" },
            body: { text: "Seu pedido saiu." },
            action: {
              name: "cta_url",
              parameters: {
                display_text: "Acompanhar",
                url: "https://x.test/pedido",
              },
            },
          },
        },
        {
          text: "Seu pedido saiu.",
          interactive: {
            kind: "cta_url",
            header: "Pedido 42",
            buttons: [{ title: "Acompanhar", url: "https://x.test/pedido" }],
          },
        },
      ],
    ])("%s", (_name, message, outgoing, stored) => {
      expect(toOutgoing(message)).toEqual(outgoing);
      expect(toStoredContent(message)).toEqual(stored);
    });

    it.each([
      ["👍", { message_id: "wamid.in", emoji: "👍" }],
      // Takes it back.
      ["", { message_id: "wamid.in", emoji: "" }],
    ])("a reaction %j", (emoji, reaction) => {
      expect(toReactionOutgoing("wamid.in", emoji)).toEqual({
        type: "reaction",
        reaction,
      });
    });

    it("is stored as the type of a received one", () => {
      expect(storedTypeOf("contacts")).toBe("contact");
      expect(storedTypeOf("interactive")).toBe("interactive");
      expect(storedTypeOf("sticker")).toBe("sticker");
      expect(storedTypeOf("reaction")).toBe("reaction");
    });
  });

  describe("mediaIdOf", () => {
    it.each([
      ["sent by us", { type: "image", image: { id: "900" } }, "900"],
      [
        "received",
        { id: "wamid.1", type: "audio", audio: { id: "901", voice: true } },
        "901",
      ],
      [
        "sent from a URL",
        { type: "image", image: { link: "https://x" } },
        null,
      ],
      ["a text", { type: "text", text: { body: "oi" } }, null],
      [
        "a sticker sent by us",
        { type: "sticker", sticker: { id: "902" } },
        "902",
      ],
      [
        "buttons",
        { type: "interactive", interactive: { type: "button" } },
        null,
      ],
      ["without its content", { type: "image" }, null],
      ["an id that is not a text", { type: "image", image: { id: 1 } }, null],
      ["an object without a type", {}, null],
      ["one that cannot be opened any more", null, null],
    ])("%s", (_name, raw, expected) => {
      expect(mediaIdOf(raw)).toBe(expected);
    });
  });

  describe("mediaTypeOf", () => {
    it.each(
      Object.entries(OFFICIAL_MEDIA).flatMap(([type, { mimeTypes }]) =>
        mimeTypes.map((mimeType) => [mimeType, type] as const),
      ),
    )("%s is %s", (mimeType, type) => {
      expect(mediaTypeOf(mimeType)).toEqual({ type, mimeType });
    });

    it("ignores the parameters, the spaces and the case", () => {
      expect(mediaTypeOf(" Audio/OGG ; codecs=opus")).toEqual({
        type: "audio",
        mimeType: "audio/ogg",
      });
    });

    it.each(["", "text/html", "image/svg+xml", "video/mp4", "image/"])(
      "refuses %j",
      (contentType) => {
        expect(mediaTypeOf(contentType)).toBeNull();
      },
    );
  });
});
