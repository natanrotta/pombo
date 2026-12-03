import { readInstagramWebhook } from "./instagram-webhook";

const ACCOUNT = "17841473733036743";
const PERSON = "998877";

const entry = (rest: object) => ({
  object: "instagram",
  entry: [{ id: ACCOUNT, time: 1796168963, ...rest }],
});
const message = (message: object, from = PERSON) => ({
  sender: { id: from },
  recipient: { id: from === ACCOUNT ? PERSON : ACCOUNT },
  timestamp: 1796168963123,
  message: { mid: "m1", ...message },
});

describe("readInstagramWebhook", () => {
  it("reads a message in both of Meta's formats", () => {
    const viaMessaging = readInstagramWebhook(
      entry({ messaging: [message({ text: "oi" })] }),
    );
    const viaChanges = readInstagramWebhook(
      entry({
        changes: [{ field: "messages", value: message({ text: "oi" }) }],
      }),
    );
    expect(viaMessaging).toEqual(viaChanges);
    expect(viaMessaging).toEqual([
      expect.objectContaining({
        kind: "message",
        accountId: ACCOUNT,
        message: expect.objectContaining({
          mid: "m1",
          peer: PERSON,
          isEcho: false,
          parts: [
            expect.objectContaining({
              mid: "m1",
              type: "text",
              content: { text: "oi" },
              occurredAt: new Date(1796168963123),
            }),
          ],
        }),
      }),
    ]);
  });

  it("reads the panel's sample, whose times are in seconds", () => {
    const [item] = readInstagramWebhook({
      object: "instagram",
      entry: [
        {
          id: "0",
          time: 1796168963,
          changes: [
            {
              field: "messages",
              value: {
                sender: { id: "12334" },
                recipient: { id: "23245" },
                timestamp: "1527459824",
                message: { mid: "random_mid", text: "random_text" },
              },
            },
          ],
        },
      ],
    })!;
    expect(item).toMatchObject({
      kind: "message",
      accountId: "0",
      message: { occurredAt: new Date(1527459824000), peer: "12334" },
    });
  });

  it("an echo is ours, and its person is the recipient", () => {
    const [item] = readInstagramWebhook(
      entry({ messaging: [message({ text: "oi", is_echo: true }, ACCOUNT)] }),
    )!;
    expect(item).toMatchObject({
      kind: "message",
      message: { isEcho: true, peer: PERSON },
    });
  });

  it("one row per file, and a story mention is a mention with its story", () => {
    const [item] = readInstagramWebhook(
      entry({
        messaging: [
          message({
            text: "olha",
            attachments: [
              { type: "image", payload: { url: "https://cdn.fbsbx.com/a" } },
              {
                type: "story_mention",
                payload: { url: "https://x.fbcdn.net/s" },
              },
              { type: "ephemeral", payload: {} },
            ],
          }),
        ],
      }),
    )!;
    expect(item?.kind === "message" && item.message.parts).toEqual([
      expect.objectContaining({
        mid: "m1",
        type: "image",
        content: { media: {}, text: "olha" },
        mediaUrl: "https://cdn.fbsbx.com/a",
      }),
      expect.objectContaining({
        mid: "m1#1",
        type: "mention",
        content: { media: {}, instagram: { context: "story_mention" } },
        mediaUrl: "https://x.fbcdn.net/s",
        occurredAt: new Date(1796168963124),
      }),
      expect.objectContaining({
        mid: "m1#2",
        type: "unsupported",
        content: { unsupported: { kind: "ephemeral" } },
        mediaUrl: null,
      }),
    ]);
  });

  it("a shared post is a share with its media id and picture, as Meta sends it", () => {
    // The shape of a real ig_post share: no text, the URL on lookaside.
    const [item] = readInstagramWebhook(
      entry({
        messaging: [
          message({
            attachments: [
              {
                type: "ig_post",
                payload: {
                  ig_post_media_id: "18012345678901234",
                  url: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1",
                },
              },
            ],
          }),
        ],
      }),
    )!;
    expect(item?.kind === "message" && item.message.parts).toEqual([
      expect.objectContaining({
        mid: "m1",
        type: "share",
        content: {
          media: {},
          instagram: {
            post: { mediaId: "18012345678901234", productType: "FEED" },
          },
        },
        mediaUrl: "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1",
      }),
    ]);
  });

  it("a reel or a story shared without a media id is still a share", () => {
    const [item] = readInstagramWebhook(
      entry({
        messaging: [
          message({
            attachments: [
              { type: "ig_reel", payload: { url: "https://x.fbcdn.net/r" } },
            ],
          }),
        ],
      }),
    )!;
    expect(item?.kind === "message" && item.message.parts[0]).toMatchObject({
      type: "share",
      content: { media: {}, instagram: { post: {} } },
    });
  });

  const partsOf = (raw: object) => {
    const [item] = readInstagramWebhook(entry({ messaging: [raw] }))!;
    return item?.kind === "message" ? item.message.parts : null;
  };
  const attachment = (type: string, payload: object = {}) =>
    message({ attachments: [{ type, payload }] });

  it.each([
    ["image", "https://x.fbcdn.net/a.jpg", "image", {}],
    ["video", "https://x.fbcdn.net/v", "video", {}],
    ["audio", "https://x.fbcdn.net/a", "audio", {}],
    ["file", "https://x.fbcdn.net/f", "document", {}],
  ])("a %s attachment is a %s file", (type, url, stored, media) => {
    expect(partsOf(attachment(type, { url }))).toEqual([
      expect.objectContaining({
        type: stored,
        content: { media },
        mediaUrl: url,
      }),
    ]);
  });

  // Real payloads of a local test: a GIF and a sticker picked in Instagram's
  // keyboard come from Giphy, whose id names which one it is (`ct=g`, `ct=s`).
  const GIPHY_GIF =
    "https://media3.giphy.com/media/v1.Y2lkPTIwMmUwMjFmYXk0ZTNoYWNnY3N2MzNpN2g2MWh0MHR5bjU0bzA4azNqZ2Z2enZrOCZlcD12MV9naWZzX2dpZklkJmN0PWc/dbTGd68lcfeSI7vWxG/200.gif";
  const GIPHY_STICKER =
    "https://media3.giphy.com/media/v1.Y2lkPTIwMmUwMjFmdWVhanRpOWxyMmI4aDVma2Y4cGt5a3hqdHMwMmN2b2R2cGJnZ3ludyZlcD12MV9naWZzX2dpZklkJmN0PXM/eAot8Ldr85y3peseC3/200.gif";

  it.each([
    ["a GIF of Giphy", attachment("image", { url: GIPHY_GIF }), "gif"],
    [
      "a sticker of Giphy",
      attachment("image", { url: GIPHY_STICKER }),
      "sticker",
    ],
    [
      "an animated image",
      attachment("animated_image", { url: "https://x.fbcdn.net/a" }),
      "gif",
    ],
    [
      "an image whose file is a GIF",
      attachment("image", { url: "https://x.fbcdn.net/a.gif?x=1" }),
      "gif",
    ],
    [
      "an image with Instagram's sticker id",
      attachment("image", {
        url: "https://x.fbcdn.net/s.png",
        sticker_id: 369239263222822,
      }),
      "sticker",
    ],
    [
      "a sticker",
      attachment("sticker", { url: "https://x.fbcdn.net/s" }),
      "sticker",
    ],
    // A photo seen once, as it came in the test: no payload at all.
    [
      "a photo seen once",
      message({ attachments: [{ type: "ephemeral" }] }),
      "ephemeral",
    ],
    [
      "an image without its file",
      message({ attachments: [{ type: "image", payload: {} }] }),
      "image",
    ],
    [
      "an attachment of a shape never seen",
      message({ attachments: [{ url: "x" }] }),
      "unknown",
    ],
    [
      "a message Meta flags as unsupported",
      message({ is_unsupported: true }),
      "unsupported",
    ],
    [
      "an unsupported message with a file",
      message({ is_unsupported: true, attachments: [{ type: "ephemeral" }] }),
      "ephemeral",
    ],
    ["a message with neither text nor file", message({}), "unknown"],
  ])("%s the person sent is kept as unsupported", (_, raw, kind) => {
    expect(partsOf(raw)).toEqual([
      expect.objectContaining({
        mid: "m1",
        type: "unsupported",
        content: { unsupported: { kind } },
        mediaUrl: null,
      }),
    ]);
  });

  it("an unsupported file keeps its caption and the files around it", () => {
    expect(
      partsOf(
        message({
          text: "olha",
          attachments: [
            { type: "image", payload: { url: GIPHY_STICKER } },
            { type: "image", payload: { url: "https://x.fbcdn.net/a.jpg" } },
          ],
        }),
      ),
    ).toEqual([
      expect.objectContaining({
        mid: "m1",
        type: "unsupported",
        content: { unsupported: { kind: "sticker" }, text: "olha" },
      }),
      expect.objectContaining({
        mid: "m1#1",
        type: "image",
        content: { media: {} },
      }),
    ]);
  });

  it("the echo of a GIF the account sent is its file, as Pingo saved the send", () => {
    expect(
      partsOf(
        message(
          {
            is_echo: true,
            attachments: [
              { type: "animated_image", payload: { url: GIPHY_GIF } },
            ],
          },
          ACCOUNT,
        ),
      ),
    ).toEqual([
      expect.objectContaining({
        type: "image",
        content: { media: { gif: true } },
        mediaUrl: GIPHY_GIF,
      }),
    ]);
  });

  it("the big heart reads as its emoji, with no file", () => {
    expect(partsOf(attachment("like_heart"))).toEqual([
      expect.objectContaining({
        type: "text",
        content: { text: "❤️" },
        mediaUrl: null,
      }),
    ]);
  });

  it.each([
    ["ig_reel", { reel_video_id: "1801", title: "Receita" }, "REELS"],
    ["reel", { reel_video_id: "1801", title: "Receita" }, "REELS"],
    ["ig_post", { ig_post_media_id: "1801", title: "Receita" }, "FEED"],
  ])(
    "a shared %s keeps its id, product and title",
    (type, payload, product) => {
      expect(
        partsOf(attachment(type, { url: "https://x.fbcdn.net/r", ...payload })),
      ).toEqual([
        expect.objectContaining({
          type: "share",
          content: {
            media: {},
            instagram: {
              post: { mediaId: "1801", productType: product, title: "Receita" },
            },
          },
        }),
      ]);
    },
  );

  it("an answer to a story points to the story, when its id is Meta's", () => {
    expect(
      partsOf(message({ text: "lindo", reply_to: { story: { id: "1790" } } })),
    ).toEqual([
      expect.objectContaining({
        content: {
          text: "lindo",
          instagram: {
            context: "story_reply",
            post: { mediaId: "1790", productType: "STORY" },
          },
        },
      }),
    ]);
  });

  it("an answer to a message quotes it on its first row only", () => {
    const parts = partsOf(
      message({
        text: "esse aqui",
        reply_to: { mid: "m0" },
        attachments: [
          { type: "image", payload: { url: "https://cdn/1.jpg" } },
          { type: "image", payload: { url: "https://cdn/2.jpg" } },
        ],
      }),
    );
    expect(parts?.map(({ content }) => content.quotedWaMessageId)).toEqual([
      "m0",
      undefined,
    ]);
    expect(
      partsOf(message({ text: "oi" }))?.[0]?.content.quotedWaMessageId,
    ).toBeUndefined();
  });

  it("a quick reply is the person's answer, with its payload", () => {
    expect(
      partsOf(message({ text: "Sim", quick_reply: { payload: "yes" } })),
    ).toEqual([
      expect.objectContaining({
        type: "interactive",
        content: {
          text: "Sim",
          reply: { kind: "quick_reply", id: "yes", title: "Sim" },
        },
      }),
    ]);
  });

  it("a postback is a message of the person, in both formats, and is never the button's message", () => {
    const tap = {
      sender: { id: PERSON },
      recipient: { id: ACCOUNT },
      timestamp: 1796168963123,
      postback: { mid: "m1", title: "Ver pedido", payload: "order" },
    };
    const viaMessaging = readInstagramWebhook(entry({ messaging: [tap] }));
    const viaChanges = readInstagramWebhook(
      entry({ changes: [{ field: "messaging_postbacks", value: tap }] }),
    );
    expect(viaMessaging).toEqual(viaChanges);
    // Its id comes from Meta's own time: a redelivery, received later, is the
    // same message.
    expect(readInstagramWebhook(entry({ messaging: [tap] }))).toEqual(
      viaMessaging,
    );
    expect(
      readInstagramWebhook(
        entry({ messaging: [{ ...tap, timestamp: undefined }] }),
      ),
    ).toEqual([{ kind: "invalid", field: "messaging" }]);
    expect(viaMessaging).toEqual([
      expect.objectContaining({
        kind: "message",
        message: expect.objectContaining({
          mid: "postback:m1:1796168963123",
          peer: PERSON,
          isEcho: false,
          parts: [
            expect.objectContaining({
              type: "interactive",
              content: {
                text: "Ver pedido",
                reply: { kind: "postback", id: "order", title: "Ver pedido" },
              },
            }),
          ],
        }),
      }),
    ]);
    expect(
      readInstagramWebhook(
        entry({
          messaging: [
            { ...tap, sender: { id: ACCOUNT }, recipient: { id: PERSON } },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("the echo of a button template has its buttons", () => {
    expect(
      partsOf(
        message(
          {
            is_echo: true,
            attachments: [
              {
                type: "template",
                payload: {
                  template_type: "button",
                  text: "Seu pedido",
                  buttons: [
                    { type: "web_url", title: "Ver", url: "https://e.com/p" },
                    { type: "postback", title: "Falar", payload: "talk" },
                  ],
                },
              },
            ],
          },
          ACCOUNT,
        ),
      ),
    ).toEqual([
      expect.objectContaining({
        type: "interactive",
        mediaUrl: null,
        content: {
          text: "Seu pedido",
          interactive: {
            kind: "button_template",
            buttons: [
              { title: "Ver", url: "https://e.com/p" },
              { title: "Falar", id: "talk" },
            ],
          },
        },
      }),
    ]);
  });

  it("a comment without its author or post is partial, to be asked of Meta", () => {
    const [partial, whole] = readInstagramWebhook(
      entry({
        changes: [
          { field: "comments", value: { id: "1786", text: "oi" } },
          {
            field: "comments",
            value: { id: "1787", from: { id: "1" }, media: { id: "2" } },
          },
        ],
      }),
    )!;
    expect(partial).toMatchObject({
      kind: "comment",
      commentId: "1786",
      isPartial: true,
    });
    expect(whole).toMatchObject({ kind: "comment", isPartial: false });
  });

  it("marks answers to stories, and deleted messages have no parts", () => {
    const items = readInstagramWebhook(
      entry({
        messaging: [
          message({ text: "lindo", reply_to: { story: { id: "s1" } } }),
          message({ mid: "m2", is_deleted: true }),
        ],
      }),
    )!;
    expect(items[0]).toMatchObject({
      message: {
        parts: [
          { content: { text: "lindo", instagram: { context: "story_reply" } } },
        ],
      },
    });
    expect(items[1]).toMatchObject({
      message: { mid: "m2", isDeleted: true, parts: [] },
    });
  });

  it("reads edits and reactions, and removing a reaction has no emoji", () => {
    const items = readInstagramWebhook(
      entry({
        changes: [
          {
            field: "message_edit",
            value: {
              sender: { id: PERSON },
              recipient: { id: ACCOUNT },
              timestamp: 233445667,
              message_edit: { mid: "m1", text: "oi!", num_edit: 1 },
            },
          },
          {
            field: "message_reactions",
            value: {
              sender: { id: PERSON },
              recipient: { id: ACCOUNT },
              timestamp: 233445667,
              reaction: { mid: "m1", action: "unreact" },
            },
          },
        ],
      }),
    );
    expect(items).toEqual([
      expect.objectContaining({
        kind: "edit",
        mid: "m1",
        text: "oi!",
        peer: PERSON,
      }),
      expect.objectContaining({ kind: "reaction", mid: "m1", emoji: "" }),
    ]);
  });

  it("reads the person's seen and delivered receipts, in both formats", () => {
    const seen = {
      sender: { id: PERSON },
      recipient: { id: ACCOUNT },
      timestamp: 1796168963123,
      read: { mid: "m9" },
    };
    const viaMessaging = readInstagramWebhook(entry({ messaging: [seen] }));
    expect(viaMessaging).toEqual([
      {
        kind: "read",
        accountId: ACCOUNT,
        peer: PERSON,
        mids: ["m9"],
        watermark: new Date(1796168963123),
      },
    ]);
    expect(
      readInstagramWebhook(
        entry({ changes: [{ field: "messaging_seen", value: seen }] }),
      ),
    ).toEqual(viaMessaging);
    expect(
      readInstagramWebhook(
        entry({
          messaging: [
            { ...seen, read: { watermark: 1796168900000 } },
            {
              ...seen,
              read: undefined,
              delivery: { mids: ["m7", "m8"], watermark: 1796168950 },
            },
          ],
        }),
      ),
    ).toEqual([
      {
        kind: "read",
        accountId: ACCOUNT,
        peer: PERSON,
        mids: [],
        watermark: new Date(1796168900000),
      },
      {
        kind: "delivery",
        accountId: ACCOUNT,
        peer: PERSON,
        mids: ["m7", "m8"],
        watermark: new Date(1796168950000),
      },
    ]);
  });

  it("ignores the account's own receipts", () => {
    expect(
      readInstagramWebhook(
        entry({
          messaging: [
            {
              sender: { id: ACCOUNT },
              recipient: { id: PERSON },
              timestamp: 1796168963123,
              read: { mid: "m9" },
            },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("reads comments, lives and mentions", () => {
    const items = readInstagramWebhook(
      entry({
        changes: [
          {
            field: "comments",
            value: {
              from: { id: "232323232", username: "test" },
              media: { id: "123123123", media_product_type: "FEED" },
              id: "17865799348089039",
              parent_id: "1231231234",
              text: "This is an example.",
            },
          },
          {
            field: "live_comments",
            value: {
              from: { id: "1" },
              media: { id: "2" },
              id: "3",
              text: "a",
            },
          },
          {
            field: "mentions",
            value: { media_id: "17887498072083520", comment_id: "178874" },
          },
        ],
      }),
    );
    expect(items).toEqual([
      expect.objectContaining({
        kind: "comment",
        isLive: false,
        commentId: "17865799348089039",
        mediaId: "123123123",
        parentId: "1231231234",
        productType: "FEED",
        author: { id: "232323232", username: "test" },
        occurredAt: new Date(1796168963000),
      }),
      expect.objectContaining({
        kind: "comment",
        isLive: true,
        parentId: null,
      }),
      expect.objectContaining({
        kind: "mention",
        mediaId: "17887498072083520",
        commentId: "178874",
      }),
    ]);
  });

  it("refuses an id that is not a number where it becomes a path of Meta's API", () => {
    expect(
      readInstagramWebhook(
        entry({
          changes: [
            {
              field: "comments",
              value: { id: "../me", text: "x", media: { id: "1" } },
            },
            { field: "mentions", value: { media_id: "1?fields=x" } },
          ],
          messaging: [message({ text: "oi" }, "../998877")],
        }),
      ),
    ).toEqual([
      { kind: "invalid", field: "messaging" },
      { kind: "invalid", field: "comments" },
      { kind: "invalid", field: "mentions" },
    ]);
  });

  it("skips what it has no use for, and flags what it cannot read", () => {
    expect(
      readInstagramWebhook(
        entry({
          changes: [
            { field: "story_insights", value: {} },
            { field: "comments", value: { text: "no id" } },
          ],
          messaging: [
            {
              sender: { id: PERSON },
              recipient: { id: ACCOUNT },
              timestamp: 1,
              // An opt-in: Pingo has no use for it.
              optin: { ref: "m1" },
            },
          ],
        }),
      ),
    ).toEqual([{ kind: "invalid", field: "comments" }]);
    expect(
      readInstagramWebhook({ object: "whatsapp_business_account", entry: [] }),
    ).toBeNull();
  });
});
