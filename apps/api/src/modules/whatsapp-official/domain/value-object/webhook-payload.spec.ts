import type { InboundMessage } from "../repository/official-inbox-repository.interface";
import {
  readWebhook,
  WEBHOOK_FIELDS,
  type WebhookItem,
} from "./webhook-payload";

const PHONE = "5511988887777";
const BSUID = "BR.13491208655302741918";
const AT = 1_764_417_600;

const contact = {
  wa_id: PHONE,
  user_id: BSUID,
  profile: { name: "Ana", username: "ana.souza" },
};

const entry = (field: string, value: unknown, id: unknown = "100") => ({
  id,
  changes: [{ field, value }],
});

const webhook = (...entries: unknown[]) => ({
  object: "whatsapp_business_account",
  entry: entries,
});

const messagesValue = (value: object) => ({
  messaging_product: "whatsapp",
  metadata: {
    display_phone_number: "5511999990000",
    phone_number_id: "200",
  },
  ...value,
});

const received = (item: object): object => ({
  from: PHONE,
  from_user_id: BSUID,
  id: "wamid.in",
  timestamp: String(AT),
  ...item,
});

const readMessages = (
  messages: unknown[],
  contacts: unknown[] | undefined = [contact],
) =>
  readWebhook(
    webhook(entry("messages", messagesValue({ contacts, messages }))),
  );

/** The only message of a webhook. */
function readOne(item: object, contacts?: unknown[]): InboundMessage {
  const items = readMessages([received(item)], contacts);
  expect(items).toHaveLength(1);
  const [only] = items as [WebhookItem];
  if (only.kind !== "message") throw new Error(`It is ${only.kind}`);
  return only.message;
}

const readStatuses = (statuses: unknown[], contacts?: unknown[]) =>
  readWebhook(
    webhook(entry("messages", messagesValue({ contacts, statuses }))),
  );

const status = (item: object = {}): object => ({
  id: "wamid.out",
  status: "delivered",
  timestamp: String(AT),
  recipient_id: PHONE,
  recipient_user_id: BSUID,
  ...item,
});

describe("readWebhook", () => {
  it.each([
    ["nothing", null],
    ["a text", "hello"],
    ["another product", { object: "instagram", entry: [] }],
    ["no entries", { object: "whatsapp_business_account" }],
    ["a change without a field", webhook({ id: "100", changes: [{}] })],
  ])("is not a webhook of ours: %s", (_name, payload) => {
    expect(readWebhook(payload)).toBeNull();
  });

  it("has nothing for an empty one, or for a field without a use", () => {
    expect(readWebhook(webhook())).toEqual([]);
    expect(readWebhook(webhook(entry("flows", { anything: 1 })))).toEqual([]);
  });

  it("has nothing for a notice with only errors of the app", () => {
    const value = messagesValue({ errors: [{ code: 130429, title: "x" }] });
    expect(readWebhook(webhook(entry("messages", value)))).toEqual([]);
  });

  it("reads a text whole", () => {
    const item = received({ type: "text", text: { body: "Oi, tudo bem?" } });

    expect(readMessages([item])).toEqual([
      {
        kind: "message",
        phoneNumberId: "200",
        message: {
          from: {
            bsuid: BSUID,
            phone: PHONE,
            username: "ana.souza",
            name: "Ana",
          },
          waMessageId: "wamid.in",
          type: "text",
          content: { text: "Oi, tudo bem?" },
          raw: item,
          media: null,
          replyToWaMessageId: null,
          isForwarded: false,
          occurredAt: new Date(AT * 1000),
          error: null,
          opensWindow: true,
        },
      },
    ]);
  });

  describe("content", () => {
    it.each([
      [
        "an image with a caption",
        { type: "image", image: { id: "1", mime_type: "image/jpeg" } },
        { caption: "Olha" },
        { text: "Olha", media: { mimeType: "image/jpeg" } },
        "image/jpeg",
      ],
      [
        "a voice message",
        {
          type: "audio",
          audio: { id: "1", mime_type: "audio/ogg; codecs=opus", voice: true },
        },
        {},
        { media: { mimeType: "audio/ogg; codecs=opus", voice: true } },
        "audio/ogg; codecs=opus",
      ],
      [
        "a document",
        {
          type: "document",
          document: {
            id: "1",
            mime_type: "application/pdf",
            filename: "nota.pdf",
          },
        },
        { caption: "A nota" },
        {
          text: "A nota",
          media: { mimeType: "application/pdf", fileName: "nota.pdf" },
        },
        "application/pdf",
      ],
      [
        "a video",
        { type: "video", video: { id: "1", mime_type: "video/mp4" } },
        {},
        { media: { mimeType: "video/mp4" } },
        "video/mp4",
      ],
      [
        "a sticker",
        {
          type: "sticker",
          sticker: { id: "1", mime_type: "image/webp", animated: false },
        },
        {},
        { media: { mimeType: "image/webp" } },
        "image/webp",
      ],
      [
        "a sticker that moves",
        {
          type: "sticker",
          sticker: { id: "1", mime_type: "image/webp", animated: true },
        },
        {},
        { media: { mimeType: "image/webp", animated: true } },
        "image/webp",
      ],
      [
        "an audio file, which is no voice message",
        {
          type: "audio",
          audio: { id: "1", mime_type: "audio/mpeg", voice: false },
        },
        {},
        { media: { mimeType: "audio/mpeg" } },
        "audio/mpeg",
      ],
      [
        "a file whose type Meta does not say",
        { type: "image", image: { id: "1" } },
        {},
        { media: {} },
        null,
      ],
    ])("reads %s", (_name, item, extra, content, mimeType) => {
      const { type } = item;
      const media = (item as Record<string, unknown>)[type] as object;
      const message = readOne({ ...item, [type]: { ...media, ...extra } });

      expect(message).toMatchObject({ type, opensWindow: true });
      expect(message.content).toEqual(content);
      expect(message.media).toEqual({ mimeType });
    });

    it.each([
      [
        { latitude: -23.5, longitude: -46.6, name: "Loja", address: "Rua 1" },
        { latitude: -23.5, longitude: -46.6, name: "Loja", address: "Rua 1" },
      ],
      [
        { latitude: "-23.5", longitude: "-46.6", address: "Rua 1" },
        { latitude: -23.5, longitude: -46.6, address: "Rua 1" },
      ],
      [
        { latitude: 0, longitude: 0 },
        { latitude: 0, longitude: 0 },
      ],
    ])("reads a location: %j", (location, expected) => {
      const message = readOne({ type: "location", location });
      expect(message.type).toBe("location");
      expect(message.content).toEqual({ location: expected });
    });

    it("reads every contact card, with its phones", () => {
      const message = readOne({
        type: "contacts",
        contacts: [
          {
            name: { formatted_name: "Bia" },
            phones: [{ phone: "+55 11", wa_id: "5511" }, { phone: "+1 2" }],
          },
          { name: {} },
          { name: { formatted_name: "Caio" } },
        ],
      });
      expect(message.type).toBe("contact");
      expect(message.content).toEqual({
        contacts: [
          { name: "Bia", phones: ["5511", "+1 2"] },
          {},
          { name: "Caio" },
        ],
      });
    });

    it("reads a contact without a name", () => {
      const message = readOne({ type: "contacts", contacts: [{}] });
      expect(message.content).toEqual({ contacts: [{}] });
    });

    it.each([
      [
        "the button of a template",
        { type: "button", button: { payload: "yes", text: "Sim" } },
        { text: "Sim", reply: { kind: "button", id: "yes", title: "Sim" } },
      ],
      [
        "a button",
        {
          type: "interactive",
          interactive: {
            type: "button_reply",
            button_reply: { id: "1", title: "Confirmar" },
          },
        },
        {
          text: "Confirmar",
          reply: { kind: "button", id: "1", title: "Confirmar" },
        },
      ],
      [
        "an item of a list",
        {
          type: "interactive",
          interactive: {
            type: "list_reply",
            list_reply: { id: "1", title: "Plano A", description: "Mensal" },
          },
        },
        { text: "Plano A", reply: { kind: "list", id: "1", title: "Plano A" } },
      ],
      [
        "a form",
        {
          type: "interactive",
          interactive: {
            type: "nfm_reply",
            nfm_reply: { name: "flow", body: "Sent", response_json: "{}" },
          },
        },
        { text: "Sent", reply: { kind: "flow", title: "Sent" } },
      ],
    ])("reads %s", (_name, item, content) => {
      const message = readOne(item);
      expect(message).toMatchObject({ type: "interactive", opensWindow: true });
      expect(message.content).toEqual(content);
    });

    it("reads an interactive answer that is new", () => {
      const message = readOne({
        type: "interactive",
        interactive: { type: "future_reply", future_reply: {} },
      });
      expect(message).toMatchObject({ type: "interactive", content: {} });
    });

    it.each([
      ["a new reaction", { message_id: "wamid.old", emoji: "👍" }, "👍"],
      ["a removed one, without the emoji", { message_id: "wamid.old" }, ""],
      ["a removed one", { message_id: "wamid.old", emoji: "" }, ""],
    ])("reads %s as a reaction, not a message", (_name, reaction, emoji) => {
      const items = readMessages([received({ type: "reaction", reaction })]);
      expect(items).toEqual([
        {
          kind: "reaction",
          phoneNumberId: expect.any(String),
          reaction: {
            from: expect.objectContaining({ bsuid: BSUID, phone: PHONE }),
            // Meta's id of the reaction itself: what a redelivery repeats.
            waMessageId: "wamid.in",
            targetWaMessageId: "wamid.old",
            emoji,
            occurredAt: new Date(AT * 1000),
          },
        },
      ]);
    });

    it("keeps what cannot be shown, with Meta's reason", () => {
      const message = readOne({
        type: "unsupported",
        errors: [
          {
            code: 131051,
            title: "Message type unknown",
            message: "Message type unknown",
            error_data: { details: "Message type is currently not supported." },
          },
        ],
      });
      expect(message).toMatchObject({
        type: "unsupported",
        content: { unsupported: { kind: "unsupported" } },
        opensWindow: true,
        error: {
          code: 131051,
          reason: "unsupported_type",
          details: "Message type is currently not supported.",
        },
      });
    });

    it.each(["poll", "text", "image", "reaction", "location"])(
      "shows as unsupported what is new or has no content: %s",
      (type) => {
        const message = readOne({ type, context: { id: "wamid.old" } });
        expect(message).toMatchObject({
          type: "unsupported",
          media: null,
          content: {
            unsupported: { kind: type },
            quotedWaMessageId: "wamid.old",
          },
        });
      },
    );

    it("keeps the message it answers, and whether it was forwarded", () => {
      expect(
        readOne({
          type: "text",
          text: { body: "sim" },
          context: { from: "5511999990000", id: "wamid.old" },
        }),
      ).toMatchObject({
        content: { text: "sim", quotedWaMessageId: "wamid.old" },
        replyToWaMessageId: "wamid.old",
        isForwarded: false,
      });
      for (const context of [
        { forwarded: true },
        { frequently_forwarded: true },
      ]) {
        expect(
          readOne({ type: "text", text: { body: "x" }, context }),
        ).toMatchObject({ isForwarded: true, replyToWaMessageId: null });
      }
    });
  });

  describe("an ad or a post that the person clicked (click-to-WhatsApp)", () => {
    const referral = {
      source_url: "https://fb.me/abc",
      source_id: "120000000000000000",
      source_type: "ad",
      headline: "Corte com 20% off",
      body: "Só nesta semana",
      media_type: "image",
      image_url: "https://scontent.test/expires.jpg",
      ctwa_clid: "ARAkLkA",
    };

    it("is kept with the message, without the links that expire", () => {
      const message = readOne({
        type: "text",
        text: { body: "Ainda vale?" },
        referral,
      });
      expect(message.type).toBe("text");
      expect(message.content).toEqual({
        text: "Ainda vale?",
        referral: {
          sourceUrl: "https://fb.me/abc",
          sourceId: "120000000000000000",
          sourceType: "ad",
          headline: "Corte com 20% off",
          body: "Só nesta semana",
          mediaType: "image",
          ctwaClid: "ARAkLkA",
        },
      });
    });

    it("with any type of message, and only what Meta said", () => {
      const message = readOne({
        type: "image",
        image: { id: "1", mime_type: "image/jpeg" },
        referral: { source_type: "post", source_id: "9" },
      });
      expect(message.content).toEqual({
        media: { mimeType: "image/jpeg" },
        referral: { sourceType: "post", sourceId: "9" },
      });
    });

    it("an empty one is nothing", () => {
      const message = readOne({
        type: "text",
        text: { body: "oi" },
        referral: {},
      });
      expect(message.content).toEqual({ text: "oi" });
    });
  });

  describe("who it is from", () => {
    const text = { type: "text", text: { body: "oi" } };
    const nobody = { from: undefined, from_user_id: undefined };

    it("a person who does not show their phone", () => {
      const { from } = readOne({ ...text, from: undefined }, [
        { user_id: BSUID, profile: { name: "Ana", username: "ana" } },
      ]);
      expect(from).toEqual({
        bsuid: BSUID,
        phone: null,
        name: "Ana",
        username: "ana",
      });
    });

    it("a person with only a phone", () => {
      const { from } = readOne({ ...text, from_user_id: undefined }, [
        { wa_id: PHONE, profile: { name: "Ana" } },
      ]);
      expect(from).toEqual({
        bsuid: null,
        phone: PHONE,
        name: "Ana",
        username: null,
      });
    });

    it("the contact says what the message does not", () => {
      expect(readOne({ ...text, from_user_id: undefined }).from).toMatchObject({
        bsuid: BSUID,
        phone: PHONE,
      });
      expect(readOne({ ...text, from: undefined }).from).toMatchObject({
        bsuid: BSUID,
        phone: PHONE,
      });
      expect(readOne({ ...text, ...nobody }).from).toMatchObject({
        bsuid: BSUID,
        phone: PHONE,
      });
    });

    it("the message alone is enough", () => {
      expect(readOne(text, []).from).toEqual({
        bsuid: BSUID,
        phone: PHONE,
        name: null,
        username: null,
      });
    });

    it("among several contacts, only its own", () => {
      const others = [
        { wa_id: "5521900000000", user_id: "BR.2", profile: { name: "Bia" } },
        contact,
      ];
      expect(readOne(text, others).from.name).toBe("Ana");
      expect(readMessages([received({ ...text, ...nobody })], others)).toEqual([
        { kind: "invalid", field: "messages" },
      ]);
    });

    it.each([
      ["by phone", { from: "5521900000000", from_user_id: undefined }],
      ["by BSUID", { from: undefined, from_user_id: "BR.2" }],
      ["by both", { from: "5521900000000", from_user_id: "BR.2" }],
    ])("never takes the only contact, if it is somebody else %s", (_n, who) => {
      const { from } = readOne({ ...text, ...who });
      // Mixing two people would merge their chats.
      expect(from).toEqual({
        bsuid: who.from_user_id ?? null,
        phone: who.from ?? null,
        name: null,
        username: null,
      });
    });

    it("what is not a phone is never used as one", () => {
      expect(
        readOne({ ...text, from: BSUID }, [{ user_id: BSUID }]).from,
      ).toMatchObject({ bsuid: BSUID, phone: null });
    });

    it("cannot be read without anybody", () => {
      expect(readMessages([received({ ...text, ...nobody })], [])).toEqual([
        { kind: "invalid", field: "messages" },
      ]);
    });
  });

  it("ignores the messages of a group", () => {
    expect(
      readMessages([
        received({ type: "text", text: { body: "x" }, group_id: "g1" }),
      ]),
    ).toEqual([]);
  });

  describe("notices of WhatsApp", () => {
    it.each(["user_changed_number", "user_changed_user_id"])(
      "%s changes who the person is",
      (type) => {
        const item = received({
          type: "system",
          system: {
            type,
            body: "Ana changed",
            wa_id: "5511977776666",
            user_id: "BR.new",
            previous_user_id: BSUID,
          },
        });
        expect(readMessages([item])).toEqual([
          {
            kind: "identity",
            phoneNumberId: "200",
            change: {
              previousBsuid: BSUID,
              current: { bsuid: "BR.new", phone: "5511977776666" },
            },
          },
        ]);
      },
    );

    it("the new phone may not be known", () => {
      const system = { user_id: "BR.new", previous_user_id: BSUID };
      expect(readMessages([received({ type: "system", system })])).toEqual([
        expect.objectContaining({
          change: {
            previousBsuid: BSUID,
            current: { bsuid: "BR.new", phone: null },
          },
        }),
      ]);
    });

    it("a change without the new id cannot be read", () => {
      const system = { wa_id: PHONE, previous_user_id: BSUID };
      expect(readMessages([received({ type: "system", system })])).toEqual([
        { kind: "invalid", field: "messages" },
      ]);
    });

    it("any other one is a message that does not open the window", () => {
      const message = readOne({
        type: "system",
        system: { type: "customer_identity_changed", body: "New code" },
      });
      expect(message).toMatchObject({
        type: "system",
        content: { text: "New code" },
        opensWindow: false,
      });
    });
  });

  describe("statuses", () => {
    it.each([
      ["sent", "SERVER_ACK"],
      ["delivered", "DELIVERY_ACK"],
      ["read", "READ"],
      ["played", "PLAYED"],
    ])("reads %s", (name, expected) => {
      expect(readStatuses([status({ status: name })])).toEqual([
        {
          kind: "status",
          phoneNumberId: "200",
          update: {
            waMessageId: "wamid.out",
            reference: null,
            status: expected,
            occurredAt: new Date(AT * 1000),
            to: { bsuid: BSUID, phone: PHONE, name: null, username: null },
            error: null,
            pricing: null,
          },
        },
      ]);
    });

    it("keeps our reference and the price", () => {
      expect(
        readStatuses([
          status({
            status: "sent",
            biz_opaque_callback_data: "message-1",
            pricing: {
              billable: true,
              pricing_model: "PMP",
              category: "utility",
              type: "regular",
            },
          }),
          status({ biz_opaque_callback_data: "", pricing: {} }),
        ]),
      ).toMatchObject([
        {
          update: {
            reference: "message-1",
            pricing: { category: "utility", type: "regular" },
          },
        },
        {
          update: { reference: null, pricing: { category: null, type: null } },
        },
      ]);
    });

    it("says why it failed", () => {
      const errors = [
        {
          code: 131047,
          title: "Re-engagement message",
          message: "Re-engagement message",
          error_data: { details: "More than 24 hours have passed." },
        },
      ];
      expect(
        readStatuses([status({ status: "failed", errors })]),
      ).toMatchObject([
        {
          update: {
            status: "FAILED",
            error: {
              code: 131047,
              reason: "window_closed",
              details: "More than 24 hours have passed.",
            },
          },
        },
      ]);
    });

    it.each([
      [
        "a new code",
        [{ code: 999999, title: "New" }],
        { code: 999999, reason: "unknown_error", details: "New" },
      ],
      [
        "a long text",
        [{ code: 131026, title: "t", message: "x".repeat(900) }],
        {
          code: 131026,
          reason: "recipient_unavailable",
          details: "x".repeat(500),
        },
      ],
      [
        "nothing inside",
        [{}],
        { code: null, reason: "unknown_error", details: null },
      ],
      [
        "no reason",
        undefined,
        { code: null, reason: "unknown_error", details: null },
      ],
    ])("a failure with %s always has an error", (_name, errors, error) => {
      expect(readStatuses([status({ status: "failed", errors })])).toEqual([
        expect.objectContaining({
          update: expect.objectContaining({ error }) as object,
        }),
      ]);
    });

    it("may not say who it was sent to", () => {
      const unknown = { recipient_id: undefined, recipient_user_id: undefined };
      expect(readStatuses([status(unknown)])).toMatchObject([
        { update: { to: null } },
      ]);
    });

    it("a status that is new says nothing", () => {
      expect(readStatuses([status({ status: "warning" })])).toEqual([]);
    });
  });

  describe("templates", () => {
    const readTemplate = (field: string, value: object) =>
      readWebhook(
        webhook(
          entry(field, {
            message_template_id: 1689556908129832,
            message_template_name: "order_update",
            message_template_language: "pt_BR",
            ...value,
          }),
        ),
      );
    const changed = (change: object) => [
      {
        kind: "template",
        wabaId: "100",
        metaTemplateId: "1689556908129832",
        change,
      },
    ];

    it.each([
      ["APPROVED", "NONE", "APPROVED", null],
      ["REJECTED", "INVALID_FORMAT", "REJECTED", "INVALID_FORMAT"],
      ["PAUSED", undefined, "PAUSED", null],
      ["REINSTATED", null, "APPROVED", null],
      ["UNARCHIVED", null, "APPROVED", null],
      ["UNPAUSED", null, "APPROVED", null],
      ["SOMETHING_NEW", null, "SOMETHING_NEW", null],
    ])("status %s (%s) is %s", (event, reason, name, rejectedReason) => {
      expect(
        readTemplate("message_template_status_update", { event, reason }),
      ).toEqual(changed({ status: name, rejectedReason }));
    });

    it("a warning does not change the status", () => {
      expect(
        readTemplate("message_template_status_update", { event: "FLAGGED" }),
      ).toEqual([]);
    });

    it("reads the quality", () => {
      expect(
        readTemplate("message_template_quality_update", {
          previous_quality_score: "GREEN",
          new_quality_score: "YELLOW",
        }),
      ).toEqual(changed({ quality: "YELLOW" }));
    });

    it("reads a category only when it has already changed", () => {
      expect(
        readTemplate("template_category_update", {
          previous_category: "UTILITY",
          new_category: "MARKETING",
        }),
      ).toEqual(changed({ category: "MARKETING" }));
      expect(
        readTemplate("template_category_update", {
          correct_category: "MARKETING",
          new_category: "UTILITY",
        }),
      ).toEqual([]);
    });

    it("what is inside it has to be imported again", () => {
      expect(
        readTemplate("message_template_components_update", {
          message_template_element: "Oi",
        }),
      ).toEqual([{ kind: "template-content", wabaId: "100" }]);
    });

    it("cannot be read without its id", () => {
      const field = "message_template_status_update";
      expect(readWebhook(webhook(entry(field, { event: "APPROVED" })))).toEqual(
        [{ kind: "invalid", field }],
      );
    });
  });

  it.each([
    "account_alerts",
    "account_review_update",
    "account_update",
    "business_capability_update",
    "phone_number_name_update",
    "phone_number_quality_update",
  ])("%s is about the account, whatever it says", (field) => {
    expect(readWebhook(webhook(entry(field, null, 100)))).toEqual([
      { kind: "account", wabaId: "100" },
    ]);
  });

  it("uses every field that it asks for", () => {
    for (const field of WEBHOOK_FIELDS) {
      expect(readWebhook(webhook(entry(field, "broken")))).toHaveLength(1);
    }
  });

  describe("several things at once", () => {
    it("reads all of them, in order, each one with its number", () => {
      const value = {
        metadata: { phone_number_id: 201 }, // as a number
        contacts: [contact],
        messages: [
          received({ id: "wamid.1", type: "text", text: { body: "1" } }),
          received({ id: "wamid.2", type: "text", text: { body: "2" } }),
        ],
        statuses: [status({ id: "wamid.3" }), status({ id: "wamid.4" })],
      };
      const items = readWebhook(
        webhook(
          {
            id: 100,
            changes: [
              { field: "messages", value },
              { field: "account_update", value: {} },
            ],
          },
          entry(
            "messages",
            messagesValue({ statuses: [status({ id: "wamid.5" })] }),
            "101",
          ),
        ),
      )!;

      expect(
        items.map((item) => {
          if (item.kind === "message") {
            return [item.phoneNumberId, item.message.waMessageId];
          }
          return item.kind === "status"
            ? [item.phoneNumberId, item.update.waMessageId]
            : item;
        }),
      ).toEqual([
        ["201", "wamid.1"],
        ["201", "wamid.2"],
        ["201", "wamid.3"],
        ["201", "wamid.4"],
        { kind: "account", wabaId: "100" },
        ["200", "wamid.5"],
      ]);
    });

    it("each thing that cannot be read is on its own", () => {
      const items = readWebhook(
        webhook(
          entry("messages", { contacts: [contact] }), // without its number
          entry(
            "messages",
            messagesValue({
              contacts: [contact],
              messages: [
                null,
                received({ type: "text", text: { body: 1 } }),
                received({ type: "text", text: { body: "ok" }, timestamp: "" }),
                received({ type: "text", text: { body: "ok" } }),
              ],
              statuses: [{ id: "wamid.out" }, status()],
            }),
          ),
        ),
      )!;

      expect(items.map(({ kind }) => kind)).toEqual([
        "invalid",
        "invalid",
        "invalid",
        "invalid",
        "message",
        "invalid",
        "status",
      ]);
    });
  });
});
