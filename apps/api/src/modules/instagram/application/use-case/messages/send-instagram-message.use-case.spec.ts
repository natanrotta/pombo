import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import type {
  InstagramSentMessage,
  StoredInstagramSend,
} from "@modules/instagram/domain/repository/instagram-sends-repository.interface";
import {
  InstagramApiError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import {
  CHAT,
  DEVICE,
  seedInstagramChat,
} from "@modules/instagram/test/instagram.factory";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { mockInstagramSendsRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { fakeContentCipher } from "@test/mocks";
import {
  type SendInstagramMessageInput,
  SendInstagramMessageUseCase,
} from "./send-instagram-message.use-case";

const IGSID = "igsid-1";
const FILE = {
  key: "media/account-1/device-1/copy-1",
  mimeType: "image/png",
  sizeBytes: 3,
};

const saved: InstagramSentMessage = {
  id: "message-1",
  deviceId: DEVICE,
  chatId: CHAT,
  isReaction: false,
  requestHash: "",
  status: "PENDING",
  error: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function setup(chat: Record<string, unknown> = {}) {
  const context = makeInstagramContext();
  const conversations = new InMemoryConversationsRepository();
  seedInstagramChat(conversations, chat);
  const outbox = mockInstagramSendsRepository();
  // Like the database: what was saved, which each step changes.
  let row: InstagramSentMessage | null = null;
  outbox.begin.mockImplementation(async (data) => {
    row = {
      ...saved,
      id: data.contentType === "reaction" ? "reaction-1" : "message-1",
      isReaction: data.contentType === "reaction",
      requestHash: data.requestHash,
    };
    return { message: row, isNew: true, to: IGSID };
  });
  outbox.findById.mockImplementation(async () => row);
  outbox.complete.mockImplementation(async () => {
    row = { ...row!, status: "DELIVERY_ACK" };
  });
  outbox.fail.mockImplementation(async (_send, error) => {
    row = { ...row!, status: "FAILED", error: { ...error, action: null } };
  });
  const sut = new SendInstagramMessageUseCase(
    context.instagram,
    conversations,
    outbox,
    context.graph,
    fakeContentCipher(),
  );
  return { ...context, conversations, outbox, sut };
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
  it("saves a text to the chat, asks Meta, and says that Meta took it", async () => {
    const { sut, outbox, graph } = setup();
    expect(await sut.execute(input())).toEqual({
      messageId: "message-1",
      chatId: CHAT,
      status: "DELIVERY_ACK",
    });
    expect(outbox.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: CHAT,
        outgoing: { kind: "text", text: "oi" },
        contentType: "text",
        content: { text: "oi" },
        source: "api",
      }),
    );
    expect(graph.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ token: expect.any(String) as string }),
      IGSID,
      { kind: "text", text: "oi" },
      null,
    );
    expect(outbox.complete).toHaveBeenCalledExactlyOnceWith(
      {
        id: "message-1",
        deviceId: DEVICE,
        outgoing: { kind: "text", text: "oi" },
      },
      "mid-1",
    );
    // Saved before Meta is asked, and Meta's answer saved after.
    const order = [outbox.begin, graph.send, outbox.complete].map(
      (step) => step.mock.invocationCallOrder[0]!,
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(outbox.fail).not.toHaveBeenCalled();
  });

  describe("when Meta does not take it", () => {
    it("a refusal fails the message, answers 422 and names it", async () => {
      const { sut, outbox, graph } = setup();
      graph.send.mockRejectedValue(new InstagramApiError(10, 2534022, "late"));
      await expect(sut.execute(input())).rejects.toMatchObject({
        statusCode: 422,
        code: ErrorCodes.META_REQUEST_FAILED,
        details: {
          messageId: "message-1",
          chatId: CHAT,
          error: { code: 10, reason: expect.any(String) as string },
        },
      });
      expect(outbox.fail).toHaveBeenCalledExactlyOnceWith(
        { id: "message-1", deviceId: DEVICE, outgoing: expect.anything() },
        expect.objectContaining({ code: 10, details: "late" }),
        expect.any(Date),
      );
      expect(outbox.complete).not.toHaveBeenCalled();
      expect(graph.send).toHaveBeenCalledOnce();
    });

    it.each([true, false])(
      "no answer (it may have arrived: %s) fails it with 503, and is never sent again",
      async (mayHaveArrived) => {
        const { sut, outbox, graph } = setup();
        graph.send.mockRejectedValue(
          new InstagramUnreachableError(mayHaveArrived),
        );
        await expect(sut.execute(input())).rejects.toMatchObject({
          statusCode: 503,
          code: ErrorCodes.META_UNAVAILABLE,
          details: {
            messageId: "message-1",
            error: { code: null, reason: "meta_unavailable" },
          },
        });
        expect(outbox.fail.mock.calls[0]![1]).toMatchObject({
          code: null,
          reason: "meta_unavailable",
          details: null,
        });
        expect(graph.send).toHaveBeenCalledOnce();
      },
    );

    it("a fault of ours fails the message and is raised as it is", async () => {
      const { sut, outbox, graph } = setup();
      const fault = new TypeError("boom");
      graph.send.mockRejectedValue(fault);
      await expect(sut.execute(input())).rejects.toBe(fault);
      expect(outbox.fail.mock.calls[0]![1]).toEqual({
        code: null,
        reason: "unknown_error",
        details: null,
      });
    });

    it("what Meta took is not failed when saving that fails", async () => {
      const { sut, outbox } = setup();
      outbox.complete.mockRejectedValue(new Error("no database"));
      await expect(sut.execute(input())).rejects.toThrow("no database");
      expect(outbox.fail).not.toHaveBeenCalled();
    });

    it("a chat that lost its person fails without asking Meta", async () => {
      const { sut, outbox, graph } = setup();
      outbox.begin.mockResolvedValueOnce({
        message: saved,
        isNew: true,
        to: null,
      });
      await expect(sut.execute(input())).rejects.toMatchObject({
        statusCode: 422,
      });
      expect(outbox.fail.mock.calls[0]![1]).toMatchObject({
        reason: "unreadable",
      });
      expect(graph.send).not.toHaveBeenCalled();
    });

    it("the same key answers with the same failure, and asks Meta nothing", async () => {
      const { sut, outbox, graph } = setup();
      outbox.findByIdempotencyKey.mockResolvedValue({
        ...saved,
        status: "FAILED",
        error: {
          code: 10,
          reason: "window_closed",
          details: null,
          action: null,
        },
        requestHash:
          "hash:" + JSON.stringify([CHAT, { type: "text", text: "oi" }, null]),
      });
      await expect(sut.execute(input())).rejects.toMatchObject({
        statusCode: 422,
        details: { messageId: "message-1", error: { reason: "window_closed" } },
      });
      expect(outbox.begin).not.toHaveBeenCalled();
      expect(graph.send).not.toHaveBeenCalled();
    });

    it("one that lost the key to another request sends nothing", async () => {
      const { sut, outbox, graph } = setup();
      outbox.begin.mockImplementationOnce(async (data) => ({
        message: { ...saved, requestHash: data.requestHash },
        isNew: false,
        to: null,
      }));
      await expect(sut.execute(input())).resolves.toEqual({
        messageId: "message-1",
        chatId: CHAT,
        status: "PENDING",
      });
      expect(graph.send).not.toHaveBeenCalled();
    });
  });

  describe("sending again one that failed", () => {
    const failed = (
      overrides: Partial<StoredInstagramSend> = {},
    ): StoredInstagramSend => ({
      id: "failed-1",
      chatId: CHAT,
      status: "FAILED",
      outgoing: { kind: "text", text: "oi", replyToMid: "mid-7" },
      contentType: "text",
      content: { text: "oi", quotedWaMessageId: "mid-7" },
      media: null,
      replyToMessageId: "quoted-1",
      ...overrides,
    });
    const again = (overrides: Record<string, unknown> = {}) => ({
      accountId: "account-1",
      deviceId: DEVICE,
      messageId: "failed-1",
      idempotencyKey: "again-1",
      source: "dashboard" as const,
      userId: "user-1",
      ...overrides,
    });

    it("saves a new message with what the old one sent, and asks Meta", async () => {
      const { sut, outbox, graph } = setup();
      outbox.findSent.mockResolvedValue(failed());
      expect(await sut.resend(again())).toEqual({
        messageId: "message-1",
        chatId: CHAT,
        status: "DELIVERY_ACK",
      });
      expect(outbox.findSent).toHaveBeenCalledWith(
        "account-1",
        DEVICE,
        "failed-1",
      );
      expect(outbox.begin).toHaveBeenCalledExactlyOnceWith({
        accountId: "account-1",
        deviceId: DEVICE,
        chatId: CHAT,
        idempotencyKey: "again-1",
        requestHash: expect.any(String) as string,
        source: "dashboard",
        sentByUserId: "user-1",
        outgoing: { kind: "text", text: "oi", replyToMid: "mid-7" },
        contentType: "text",
        content: { text: "oi", quotedWaMessageId: "mid-7" },
        media: null,
        replyToMessageId: "quoted-1",
        now: expect.any(Date) as Date,
      });
      expect(graph.send).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        IGSID,
        { kind: "text", text: "oi" },
        "mid-7",
      );
    });

    it.each([
      ["is not of this device", null],
      ["did not fail", failed({ status: "DELIVERY_ACK" })],
      ["is still being sent", failed({ status: "PENDING" })],
      ["no longer has what it sent", failed({ outgoing: null })],
    ])("refuses one that %s", async (_name, original) => {
      const { sut, outbox, graph } = setup();
      outbox.findSent.mockResolvedValue(original);
      await expect(sut.resend(again())).rejects.toMatchObject(
        original === null
          ? { statusCode: 404, code: ErrorCodes.MESSAGE_NOT_FOUND }
          : { statusCode: 409, code: ErrorCodes.MESSAGE_NOT_RESENDABLE },
      );
      expect(outbox.begin).not.toHaveBeenCalled();
      expect(graph.send).not.toHaveBeenCalled();
    });

    it("refuses once the 24 h window closed", async () => {
      const { sut, outbox } = setup({
        windowClosesAt: new Date(Date.now() - 1000),
      });
      outbox.findSent.mockResolvedValue(failed());
      await expect(sut.resend(again())).rejects.toMatchObject({
        code: ErrorCodes.WINDOW_CLOSED,
      });
      expect(outbox.begin).not.toHaveBeenCalled();
    });

    it("a token limited to other chats may not send it again", async () => {
      const { sut, outbox } = setup();
      outbox.findSent.mockResolvedValue(failed());
      await expect(
        sut.resend(again({ source: "api", allowedRecipients: ["another"] })),
      ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
      expect(outbox.begin).not.toHaveBeenCalled();
    });

    it("the same key sends it again only once, and is a conflict for another message", async () => {
      const { sut, outbox, graph } = setup();
      outbox.findSent.mockResolvedValue(failed());
      const first = await sut.resend(again());
      const [{ requestHash }] = outbox.begin.mock.calls[0]!;
      outbox.findByIdempotencyKey.mockResolvedValue({
        ...saved,
        status: "DELIVERY_ACK",
        requestHash,
      });
      await expect(sut.resend(again())).resolves.toEqual(first);
      expect(graph.send).toHaveBeenCalledOnce();
      await expect(
        sut.resend(again({ messageId: "failed-2" })),
      ).rejects.toMatchObject({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT });
    });

    it("a file goes as the link that was saved", async () => {
      const { sut, outbox, graph } = setup();
      outbox.findSent.mockResolvedValue(
        failed({
          outgoing: {
            kind: "file",
            type: "image",
            source: { url: "https://s3.test/a?sig=1" },
          },
          contentType: "image",
          content: { media: {} },
          media: FILE,
          replyToMessageId: null,
        }),
      );
      await sut.resend(again());
      expect(graph.send).toHaveBeenCalledWith(
        expect.anything(),
        IGSID,
        { kind: "file", type: "image", url: "https://s3.test/a?sig=1" },
        null,
      );
      expect(outbox.begin).toHaveBeenCalledWith(
        expect.objectContaining({ media: FILE }),
      );
    });
  });

  it("never sends to a chat that only has comments and mentions", async () => {
    const { sut, outbox } = setup({ igsid: null, windowClosesAt: null });
    await expect(sut.execute(input())).rejects.toMatchObject({
      code: ErrorCodes.INSTAGRAM_PUBLIC_ONLY_CHAT,
    });
    expect(outbox.begin).not.toHaveBeenCalled();
  });

  it("never sends outside of the 24 h window", async () => {
    const closed = setup({ windowClosesAt: new Date(Date.now() - 1000) });
    await expect(closed.sut.execute(input())).rejects.toMatchObject({
      code: ErrorCodes.WINDOW_CLOSED,
    });
    const never = setup({ windowClosesAt: null });
    await expect(never.sut.execute(input())).rejects.toMatchObject({
      code: ErrorCodes.WINDOW_CLOSED,
    });
    const soon = setup({ windowClosesAt: new Date(Date.now() + 10 * 60_000) });
    await soon.sut.execute(input());
    expect(soon.graph.send).toHaveBeenCalledOnce();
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
        mediaFile: FILE,
      }),
    );
    expect(outbox.begin).toHaveBeenCalledWith(
      expect.objectContaining({ media: FILE }),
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
    const [first, again, other] = outbox.begin.mock.calls.map(
      ([data]) => data.requestHash,
    );
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });

  it("a text is never linked to an upload", async () => {
    const { sut, outbox } = setup();
    await sut.execute(input({ mediaUploadId: "upload-1", mediaFile: FILE }));
    expect(outbox.begin).toHaveBeenCalledWith(
      expect.objectContaining({ media: null }),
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
    expect(outbox.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        outgoing: { kind: "text", text: "oi", replyToMid: "mid-7" },
        content: { text: "oi", quotedWaMessageId: "mid-7" },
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
    const { sut, outbox, graph } = setup({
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
    expect(outbox.begin).not.toHaveBeenCalled();
    expect(graph.send).not.toHaveBeenCalled();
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
      expect(outbox.begin).toHaveBeenCalledWith(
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

    it("is saved as a row that is never shown, and goes to the person's message at Meta", async () => {
      const { sut, outbox, graph, target } = setupWithTarget();
      expect(await sut.execute(react(target.id))).toEqual({
        messageId: "reaction-1",
        chatId: CHAT,
        status: "DELIVERY_ACK",
      });
      expect(outbox.begin).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          chatId: CHAT,
          outgoing: { kind: "reaction", mid: "mid-9", react: true },
          contentType: "reaction",
          content: {},
        }),
      );
      expect(graph.react).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        IGSID,
        "mid-9",
        true,
      );
      expect(graph.send).not.toHaveBeenCalled();
      // A reaction has no id at Meta.
      expect(outbox.complete).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: "reaction-1" }),
        null,
      );
    });

    it("one that Meta refuses fails like a message", async () => {
      const { sut, outbox, graph, target } = setupWithTarget();
      graph.react.mockRejectedValue(new InstagramApiError(100, null, null));
      await expect(sut.execute(react(target.id))).rejects.toMatchObject({
        statusCode: 422,
        details: { messageId: "reaction-1" },
      });
      expect(outbox.fail).toHaveBeenCalledOnce();
    });

    it("takes ❤ in both forms, and an empty one takes it back", async () => {
      const { sut, graph, target } = setupWithTarget();
      await sut.execute(react(target.id, "❤️"));
      await sut.execute({ ...react(target.id, ""), idempotencyKey: "key-2" });
      expect(graph.react.mock.calls.map(([, , , isOn]) => isOn)).toEqual([
        true,
        false,
      ]);
    });

    it("refuses any other emoji before anything is saved", async () => {
      const { sut, outbox, graph, target } = setupWithTarget();
      await expect(sut.execute(react(target.id, "👍"))).rejects.toMatchObject({
        code: ErrorCodes.CHANNEL_NOT_SUPPORTED,
      });
      expect(outbox.begin).not.toHaveBeenCalled();
      expect(graph.react).not.toHaveBeenCalled();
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
        expect(outbox.begin).not.toHaveBeenCalled();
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
      expect(outbox.begin).not.toHaveBeenCalled();
    });
  });
});
