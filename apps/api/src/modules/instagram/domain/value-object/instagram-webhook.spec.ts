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
          instagram: { post: { mediaId: "18012345678901234" } },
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
              read: { mid: "m1" },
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
