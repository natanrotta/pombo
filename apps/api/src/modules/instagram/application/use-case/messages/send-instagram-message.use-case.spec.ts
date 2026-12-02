import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { INSTAGRAM_OUTBOX_QUEUE } from "@modules/instagram/domain/value-object/instagram-queues";
import {
  CHAT,
  DEVICE,
  seedInstagramChat,
} from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { mockInstagramOutboxRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { fakeContentCipher, mockQueueProvider } from "@test/mocks";
import {
  type SendInstagramMessageInput,
  SendInstagramMessageUseCase,
} from "./send-instagram-message.use-case";

const saved = {
  id: "message-1",
  deviceId: DEVICE,
  chatId: CHAT,
  isReaction: false,
  requestHash: "",
  status: "PENDING" as const,
  error: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function setup(chat: Record<string, unknown> = {}) {
  const context = makeInstagramContext();
  const conversations = new InMemoryConversationsRepository();
  seedInstagramChat(conversations, chat);
  const outbox = mockInstagramOutboxRepository();
  outbox.enqueue.mockImplementation(async (data) => ({
    message: { ...saved, requestHash: data.requestHash },
    isNew: true,
  }));
  outbox.enqueueReaction.mockImplementation(async (data) => ({
    message: {
      ...saved,
      id: "reaction-1",
      isReaction: true,
      requestHash: data.requestHash,
    },
    isNew: true,
  }));
  const queues = mockQueueProvider();
  const sut = new SendInstagramMessageUseCase(
    context.instagram,
    conversations,
    outbox,
    queues,
    fakeContentCipher(),
    context.config,
  );
  return { ...context, conversations, outbox, queues, sut };
}

const input = (
  overrides: Partial<SendInstagramMessageInput> = {},
): SendInstagramMessageInput => ({
  accountId: "account-1",
  deviceId: DEVICE,
  chatId: CHAT,
  message: { type: "text", text: "oi" },
  idempotencyKey: "key-1",
  source: "api",
  ...overrides,
});

describe("SendInstagramMessageUseCase", () => {
  it("queues a text to the chat, and wakes its worker", async () => {
    const { sut, outbox, queues } = setup();
    expect(await sut.execute(input())).toEqual({
      messageId: "message-1",
      chatId: CHAT,
      status: "PENDING",
    });
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: CHAT,
        outgoing: { kind: "text", text: "oi" },
        contentType: "text",
        content: { text: "oi" },
        source: "api",
      }),
    );
    expect(queues.announce).toHaveBeenCalledWith(INSTAGRAM_OUTBOX_QUEUE, {
      chatId: CHAT,
    });
  });

  it("never sends to a chat that only has comments and mentions", async () => {
    const { sut, outbox } = setup({ igsid: null, windowClosesAt: null });
    await expect(sut.execute(input())).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_PUBLIC_ONLY_CHAT,
    });
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it("never sends outside of the 24 h window, and expires with it", async () => {
    const closed = setup({ windowClosesAt: new Date(Date.now() - 1000) });
    await expect(closed.sut.execute(input())).rejects.toMatchObject({
      code: ErrorCodes.WINDOW_CLOSED,
    });
    const never = setup({ windowClosesAt: null });
    await expect(never.sut.execute(input())).rejects.toMatchObject({
      code: ErrorCodes.WINDOW_CLOSED,
    });
    const closesAt = new Date(Date.now() + 10 * 60_000);
    const soon = setup({ windowClosesAt: closesAt });
    await soon.sut.execute(input());
    expect(soon.outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: closesAt }),
    );
  });

  it("an upload is only a key of this device until it leaves", async () => {
    const { sut, outbox } = setup();
    await sut.execute(
      input({ message: { type: "image", media: { mediaId: "abc.jpg" } } }),
    );
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        outgoing: {
          kind: "file",
          type: "image",
          source: { storageKey: `instagram/${DEVICE}/abc.jpg` },
        },
        contentType: "image",
        content: { media: {} },
      }),
    );
  });

  it("a token sends a file from a URL only with that permission", async () => {
    const message = {
      type: "image" as const,
      media: { url: "https://x.com/a.png" },
    };
    await expect(setup().sut.execute(input({ message }))).rejects.toMatchObject(
      {
        code: ErrorCodes.MEDIA_URL_NOT_ALLOWED,
      },
    );
    await expect(
      setup().sut.execute(input({ message, allowMediaUrls: true })),
    ).resolves.toBeDefined();
    await expect(
      setup().sut.execute(input({ message, source: "dashboard" })),
    ).resolves.toBeDefined();
  });

  it("a file the account uploaded needs no permission, and is linked", async () => {
    const { sut, outbox } = setup();
    await sut.execute(
      input({
        message: { type: "image", media: { url: "https://s3.test/a?sig=1" } },
        mediaUploadId: "upload-1",
      }),
    );
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ mediaUploadId: "upload-1" }),
    );
  });

  it("an upload is the same request whatever link it was given", async () => {
    const { sut, outbox } = setup();
    const send = (link: string, mediaUploadId: string) =>
      sut.execute(
        input({
          message: { type: "image", media: { url: link } },
          mediaUploadId,
        }),
      );
    await send("https://s3.test/a?sig=1", "upload-1");
    await send("https://s3.test/a?sig=2", "upload-1");
    await send("https://s3.test/a?sig=1", "upload-2");
    const [first, again, other] = outbox.enqueue.mock.calls.map(
      ([data]) => data.requestHash,
    );
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });

  it("a text is never linked to an upload", async () => {
    const { sut, outbox } = setup();
    await sut.execute(input({ mediaUploadId: "upload-1" }));
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ mediaUploadId: null }),
    );
  });

  it("a token limited to other chats cannot send to this one", async () => {
    await expect(
      setup().sut.execute(input({ allowedRecipients: ["another-chat"] })),
    ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    await expect(
      setup().sut.execute(input({ allowedRecipients: [CHAT] })),
    ).resolves.toBeDefined();
  });

  it("a chat of another device does not exist", async () => {
    await expect(
      setup().sut.execute(
        input({ chatId: "3f1c2f0e-0000-4000-8000-0000000000c9" }),
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.CHAT_NOT_FOUND });
  });

  it("answers what was read, and refuses when something newer came", async () => {
    const { sut, conversations } = setup();
    const read = conversations.addMessage({
      deviceId: DEVICE,
      chatJid: null,
      chatId: CHAT,
      sentAt: new Date(Date.now() - 2000),
    });
    await expect(
      sut.execute(input({ lastMessageId: read.id })),
    ).resolves.toBeDefined();
    conversations.addMessage({
      deviceId: DEVICE,
      chatJid: null,
      chatId: CHAT,
      sentAt: new Date(),
    });
    await expect(
      sut.execute(input({ idempotencyKey: "key-2", lastMessageId: read.id })),
    ).rejects.toMatchObject({ code: ErrorCodes.CHAT_CHANGED });
  });

  it("quotes a message of the same chat by its id at Meta", async () => {
    const { sut, conversations, outbox } = setup();
    const quoted = conversations.addMessage({
      deviceId: DEVICE,
      chatJid: null,
      chatId: CHAT,
      waMessageId: "mid-7#1",
    });
    await sut.execute(input({ replyToMessageId: quoted.id }));
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        outgoing: { kind: "text", text: "oi", replyToMid: "mid-7" },
        replyToMessageId: quoted.id,
      }),
    );
    const elsewhere = conversations.addMessage({
      deviceId: DEVICE,
      chatJid: "x@lid",
    });
    await expect(
      sut.execute(
        input({ idempotencyKey: "key-3", replyToMessageId: elsewhere.id }),
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
    // A deleted message cannot be quoted at Meta, nor a comment, a mention
    // or a tap on a button, whose ids are Pingo's.
    for (const [key, overrides] of [
      ["key-5", { deletedAt: new Date() }],
      ["key-6", { type: "comment", waMessageId: "comment:178" }],
      ["key-7", { type: "interactive", waMessageId: "postback:m:1" }],
    ] as const) {
      const unquotable = conversations.addMessage({
        deviceId: DEVICE,
        chatJid: null,
        chatId: CHAT,
        waMessageId: `mid-${key}`,
        ...overrides,
      });
      await expect(
        sut.execute(
          input({ idempotencyKey: key, replyToMessageId: unquotable.id }),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
    }
  });

  it("a replay returns the first answer, even after the window closed", async () => {
    const { sut, outbox, queues } = setup({
      windowClosesAt: new Date(Date.now() - 1000),
    });
    outbox.findByIdempotencyKey.mockResolvedValue({
      ...saved,
      requestHash:
        "hash:" + JSON.stringify([CHAT, { type: "text", text: "oi" }, null]),
    });
    await expect(sut.execute(input())).resolves.toMatchObject({
      messageId: "message-1",
    });
    expect(outbox.enqueue).not.toHaveBeenCalled();
    expect(queues.announce).not.toHaveBeenCalled();
    await expect(
      sut.execute(input({ message: { type: "text", text: "outro" } })),
    ).rejects.toMatchObject({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT });
  });

  describe("every type", () => {
    const url = "https://cdn.example.com/f";
    it.each([
      [
        "a GIF, as an image that plays",
        { type: "gif", media: { url } },
        { kind: "file", type: "image", source: { url } },
        "image",
        { media: { gif: true } },
      ],
      [
        "a video",
        { type: "video", media: { url } },
        { kind: "file", type: "video", source: { url } },
        "video",
        { media: {} },
      ],
      [
        "an audio",
        { type: "audio", media: { url } },
        { kind: "file", type: "audio", source: { url } },
        "audio",
        { media: {} },
      ],
      [
        "a PDF, with its name for the chat",
        { type: "document", media: { url }, fileName: "menu.pdf" },
        { kind: "file", type: "file", source: { url } },
        "document",
        { media: { fileName: "menu.pdf" } },
      ],
      [
        "the heart, which reads as its emoji",
        { type: "heart" },
        { kind: "heart" },
        "text",
        { text: "❤️" },
      ],
      [
        "quick replies, whose payload is the button's id",
        {
          type: "buttons",
          text: "Qual horário?",
          buttons: [
            { id: "am", title: "Manhã" },
            { id: "pm", title: "Tarde" },
          ],
        },
        {
          kind: "text",
          text: "Qual horário?",
          quickReplies: [
            { title: "Manhã", payload: "am" },
            { title: "Tarde", payload: "pm" },
          ],
        },
        "interactive",
        {
          text: "Qual horário?",
          interactive: {
            kind: "quick_replies",
            buttons: [
              { id: "am", title: "Manhã" },
              { id: "pm", title: "Tarde" },
            ],
          },
        },
      ],
      [
        "a button template with its link",
        {
          type: "cta_url",
          text: "Veja o cardápio",
          buttonText: "Abrir",
          url: "https://example.com/menu",
        },
        {
          kind: "links",
          text: "Veja o cardápio",
          buttons: [{ title: "Abrir", url: "https://example.com/menu" }],
        },
        "interactive",
        {
          text: "Veja o cardápio",
          interactive: {
            kind: "button_template",
            buttons: [{ title: "Abrir", url: "https://example.com/menu" }],
          },
        },
      ],
    ] satisfies [
      string,
      SendInstagramMessageInput["message"],
      unknown,
      string,
      unknown,
    ][])("%s", async (_name, message, outgoing, contentType, content) => {
      const { sut, outbox } = setup();
      await sut.execute(input({ message, source: "dashboard" }));
      expect(outbox.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({ outgoing, contentType, content }),
      );
    });

    it("any file from a URL needs the token's permission", async () => {
      await expect(
        setup().sut.execute(
          input({ message: { type: "video", media: { url } } }),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_URL_NOT_ALLOWED });
    });
  });

  describe("a reaction", () => {
    const setupWithTarget = (overrides: Record<string, unknown> = {}) => {
      const context = setup();
      const target = context.conversations.addMessage({
        deviceId: DEVICE,
        chatJid: null,
        chatId: CHAT,
        waMessageId: "mid-9#1",
        ...overrides,
      });
      return { ...context, target };
    };
    const react = (messageId: string, emoji = "❤") =>
      input({ message: { type: "reaction", messageId, emoji } });

    it("is queued with no message, to the person's message at Meta", async () => {
      const { sut, outbox, queues, target } = setupWithTarget();
      expect(await sut.execute(react(target.id))).toEqual({
        messageId: "reaction-1",
        chatId: CHAT,
        status: "PENDING",
      });
      expect(outbox.enqueueReaction).toHaveBeenCalledWith(
        expect.objectContaining({
          chatId: CHAT,
          reaction: { kind: "reaction", mid: "mid-9", react: true },
        }),
      );
      expect(outbox.enqueue).not.toHaveBeenCalled();
      expect(queues.announce).toHaveBeenCalledWith(INSTAGRAM_OUTBOX_QUEUE, {
        chatId: CHAT,
      });
    });

    it("takes ❤ in both forms, and an empty one takes it back", async () => {
      const { sut, outbox, target } = setupWithTarget();
      await sut.execute(react(target.id, "❤️"));
      await sut.execute({ ...react(target.id, ""), idempotencyKey: "key-2" });
      expect(
        outbox.enqueueReaction.mock.calls.map(([data]) => data.reaction.react),
      ).toEqual([true, false]);
    });

    it("refuses any other emoji before anything is queued", async () => {
      const { sut, outbox, queues, target } = setupWithTarget();
      await expect(sut.execute(react(target.id, "👍"))).rejects.toMatchObject({
        code: ErrorCodes.CHANNEL_NOT_SUPPORTED,
      });
      expect(outbox.enqueueReaction).not.toHaveBeenCalled();
      expect(queues.announce).not.toHaveBeenCalled();
    });

    it("only to a direct message the person sent, still there", async () => {
      for (const overrides of [
        { fromMe: true },
        { deletedAt: new Date() },
        { type: "comment", waMessageId: "comment:178" },
        { waMessageId: null },
      ]) {
        const { sut, outbox, target } = setupWithTarget(overrides);
        await expect(sut.execute(react(target.id))).rejects.toMatchObject({
          code: ErrorCodes.MESSAGE_NOT_REACTABLE,
        });
        expect(outbox.enqueueReaction).not.toHaveBeenCalled();
      }
      const { sut, conversations } = setup();
      const elsewhere = conversations.addMessage({
        deviceId: DEVICE,
        chatJid: "x@lid",
      });
      await expect(sut.execute(react(elsewhere.id))).rejects.toMatchObject({
        code: ErrorCodes.MESSAGE_NOT_FOUND,
      });
    });

    it("only within the 24 h window", async () => {
      const { sut, outbox, conversations } = setup({
        windowClosesAt: new Date(Date.now() - 1000),
      });
      const target = conversations.addMessage({
        deviceId: DEVICE,
        chatJid: null,
        chatId: CHAT,
      });
      await expect(sut.execute(react(target.id))).rejects.toMatchObject({
        code: ErrorCodes.WINDOW_CLOSED,
      });
      expect(outbox.enqueueReaction).not.toHaveBeenCalled();
    });
  });
});
