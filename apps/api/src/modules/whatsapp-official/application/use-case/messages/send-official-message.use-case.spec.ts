import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import type { OfficialMessage } from "@modules/whatsapp-official/domain/repository/official-outbox-repository.interface";
import { OUTBOX_QUEUE } from "@modules/whatsapp-official/domain/value-object/official-queues";
import {
  mockMessageTemplatesRepository,
  mockOfficialOutboxRepository,
} from "@modules/whatsapp-official/test/mock-official.repositories";
import {
  makeOfficialMessage,
  makeTemplate,
} from "@modules/whatsapp-official/test/official.factory";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { fakeContentCipher, mockQueueProvider } from "@test/mocks";
import {
  type SendOfficialMessageInput,
  SendOfficialMessageUseCase,
} from "./send-official-message.use-case";

const NOW = new Date("2025-01-01T12:00:00Z");
const HOUR_MS = 60 * 60 * 1000;
const PHONE = "5511988887777";
const inHours = (hours: number): Date =>
  new Date(NOW.getTime() + hours * HOUR_MS);

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const conversations = new InMemoryConversationsRepository();
  const outbox = mockOfficialOutboxRepository();
  const templates = mockMessageTemplatesRepository();
  const queues = mockQueueProvider();

  // Like the database: one message per key.
  const saved = new Map<string, OfficialMessage>();
  outbox.findByIdempotencyKey.mockImplementation(
    async (_deviceId, key) => saved.get(key) ?? null,
  );
  outbox.enqueue.mockImplementation(async (data) => {
    const previous = saved.get(data.idempotencyKey);
    if (previous) return { message: previous, isNew: false };
    const message = makeOfficialMessage({
      chatId: "chatId" in data.to ? data.to.chatId : "chat-new",
      requestHash: data.requestHash,
    });
    saved.set(data.idempotencyKey, message);
    return { message, isNew: true };
  });

  const addChat = (
    windowClosesAt: Date | null,
    overrides: { id?: string; phone?: string | null } = {},
  ): void =>
    conversations.addChat({
      id: "chat-1",
      type: "WHATSAPP_OFFICIAL",
      deviceId: "device-1",
      jid: null,
      phone: PHONE,
      windowClosesAt,
      ...overrides,
    });

  const sut = new SendOfficialMessageUseCase(
    context.official,
    conversations,
    outbox,
    templates,
    queues,
    fakeContentCipher(),
    context.config,
  );
  const execute = (input: Partial<SendOfficialMessageInput> = {}) =>
    sut.execute({
      accountId: "account-1",
      deviceId: "device-1",
      idempotencyKey: "key-1",
      source: "dashboard",
      userId: "user-1",
      to: { chatId: "chat-1" },
      message: { type: "text", text: "oi" },
      ...input,
    });
  const enqueued = () => {
    expect(outbox.enqueue).toHaveBeenCalledOnce();
    return outbox.enqueue.mock.calls[0]![0];
  };
  return {
    ...context,
    conversations,
    outbox,
    templates,
    queues,
    saved,
    addChat,
    execute,
    enqueued,
  };
}

describe("SendOfficialMessageUseCase", () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());

  describe("the last message that the caller read", () => {
    const changed = { code: ErrorCodes.CHAT_CHANGED };
    const prepare = () => {
      const context = setup();
      context.addChat(inHours(2));
      const add = (minute: number) =>
        context.conversations.addMessage({
          deviceId: "device-1",
          chatJid: null,
          chatId: "chat-1",
          sentAt: new Date(NOW.getTime() - HOUR_MS + minute * 60_000),
        }).id;
      return { ...context, add };
    };

    it("lets the answer go when it is the newest one", async () => {
      const { execute, add, outbox } = prepare();
      add(0);
      const lastMessageId = add(1);
      await execute({ lastMessageId });
      expect(outbox.enqueue).toHaveBeenCalledOnce();
    });

    it("refuses the answer when there is a newer one, or it is not in the chat", async () => {
      const { execute, add, outbox } = prepare();
      const lastMessageId = add(1);
      add(2);
      await expect(execute({ lastMessageId })).rejects.toMatchObject(changed);
      await expect(execute({ lastMessageId: "another" })).rejects.toMatchObject(
        changed,
      );
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it("does not refuse a repeated request, whose own message is newer", async () => {
      const { execute, add } = prepare();
      const lastMessageId = add(1);
      const first = await execute({ lastMessageId });
      add(2);
      expect(await execute({ lastMessageId })).toEqual(first);
    });
  });

  it("saves the message, and only then asks for it to be sent", async () => {
    const { execute, addChat, outbox, queues, enqueued } = setup();
    addChat(inHours(2));
    queues.announce.mockImplementation(async () => {
      expect(outbox.enqueue).toHaveBeenCalledOnce();
    });

    const result = await execute();

    expect(result).toEqual({
      messageId: expect.any(String) as string,
      chatId: "chat-1",
      status: "PENDING",
    });
    expect(enqueued()).toEqual({
      accountId: "account-1",
      deviceId: "device-1",
      to: { chatId: "chat-1" },
      idempotencyKey: "key-1",
      requestHash: expect.any(String) as string,
      source: "dashboard",
      sentByUserId: "user-1",
      templateId: null,
      outgoing: { type: "text", text: { body: "oi", preview_url: true } },
      content: { text: "oi" },
      hasMedia: false,
      replyToMessageId: null,
      mediaUploadId: null,
      expiresAt: inHours(2),
      now: NOW,
    });
    expect(queues.announce).toHaveBeenCalledExactlyOnceWith(OUTBOX_QUEUE, {
      chatId: "chat-1",
    });
  });

  it("a token has no user, and a file is marked as one", async () => {
    const { execute, addChat, enqueued } = setup();
    addChat(inHours(2));
    await execute({
      source: "api",
      userId: undefined,
      message: {
        type: "document",
        media: { mediaId: "900" },
        fileName: "a.pdf",
      },
    });
    expect(enqueued()).toMatchObject({
      source: "api",
      sentByUserId: null,
      hasMedia: true,
      outgoing: { document: { id: "900", filename: "a.pdf" } },
      content: { media: { fileName: "a.pdf" } },
    });
  });

  describe("refuses before anything else", () => {
    it("when it is turned off", async () => {
      const { execute, outbox } = setup({ WHATSAPP_OFFICIAL_ENABLED: false });
      await expect(execute()).rejects.toMatchObject({
        code: ErrorCodes.OFFICIAL_DISABLED,
      });
      expect(outbox.findByIdempotencyKey).not.toHaveBeenCalled();
    });

    it("another account's device", async () => {
      const { execute, accounts, outbox } = setup();
      accounts.findCredentials.mockResolvedValue(null);
      await expect(execute()).rejects.toMatchObject({
        code: ErrorCodes.DEVICE_NOT_FOUND,
      });
      expect(outbox.findByIdempotencyKey).not.toHaveBeenCalled();
    });

    it.each([0, 201])("a key with %i characters", async (length) => {
      const { execute, addChat, outbox } = setup();
      addChat(inHours(2));
      await expect(
        execute({ idempotencyKey: "k".repeat(length) }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it("but not the longest key", async () => {
      const { execute, addChat } = setup();
      addChat(inHours(2));
      await expect(
        execute({ idempotencyKey: "k".repeat(200) }),
      ).resolves.toBeDefined();
    });
  });

  describe("who it goes to", () => {
    it("finds the chat of a phone", async () => {
      const { execute, addChat, enqueued } = setup();
      addChat(inHours(2));
      await execute({ to: { phone: PHONE } });
      expect(enqueued().to).toEqual({ chatId: "chat-1" });
    });

    it("a phone without a chat can only get a template", async () => {
      const { execute, templates, enqueued, outbox, queues } = setup();
      const to = { phone: PHONE };
      await expect(execute({ to })).rejects.toMatchObject({
        statusCode: 409,
        code: ErrorCodes.WINDOW_CLOSED,
      });
      expect(outbox.enqueue).not.toHaveBeenCalled();

      templates.find.mockResolvedValue(makeTemplate());
      const { chatId } = await execute({
        to,
        message: {
          type: "template",
          templateId: "t",
          variables: { "body.1": "Ana" },
        },
      });
      expect(enqueued().to).toEqual({ phone: PHONE });
      expect(chatId).toBe("chat-new");
      expect(queues.announce).toHaveBeenCalledWith(OUTBOX_QUEUE, { chatId });
    });

    it("does not see the chat of another device", async () => {
      const { execute, conversations, outbox } = setup();
      conversations.addChat({
        id: "chat-1",
        deviceId: "device-2",
        jid: null,
        windowClosesAt: inHours(2),
      });
      await expect(execute()).rejects.toMatchObject({
        statusCode: 404,
        code: ErrorCodes.CHAT_NOT_FOUND,
      });
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it.each<[string, SendOfficialMessageInput["to"], string[], boolean]>([
      ["nobody is limited", { chatId: "chat-1" }, [], true],
      ["by the id of the chat", { chatId: "chat-1" }, ["chat-1"], true],
      ["by the phone of the chat", { chatId: "chat-1" }, [PHONE], true],
      ["a phone, by the id of its chat", { phone: PHONE }, ["chat-1"], true],
      ["a phone", { phone: PHONE }, [PHONE], true],
      ["somebody else", { chatId: "chat-1" }, ["chat-2", "5511"], false],
      ["somebody else's phone", { phone: PHONE }, ["5521900000000"], false],
    ])(
      "the limits of a token: %s",
      async (_name, to, allowedRecipients, isOk) => {
        const { execute, addChat, outbox } = setup();
        addChat(inHours(2));
        const sent = execute({ source: "api", to, allowedRecipients });
        if (isOk) {
          await expect(sent).resolves.toMatchObject({ chatId: "chat-1" });
          return;
        }
        await expect(sent).rejects.toMatchObject({
          statusCode: 403,
          code: ErrorCodes.RECIPIENT_NOT_ALLOWED,
        });
        expect(outbox.enqueue).not.toHaveBeenCalled();
      },
    );

    it("a limited token does not learn about a chat without a phone, or a new phone", async () => {
      const { execute, addChat } = setup();
      addChat(inHours(2), { phone: null });
      const allowedRecipients = ["chat-2"];
      for (const to of [{ chatId: "chat-1" }, { phone: PHONE }]) {
        await expect(
          execute({ source: "api", to, allowedRecipients }),
        ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
      }
    });
  });

  describe("files from a URL", () => {
    const media = { url: "https://x.test/a.png" };
    const messages: SendOfficialMessageInput["message"][] = [
      { type: "image", media },
      { type: "audio", media },
      { type: "document", media, fileName: "a.pdf" },
      {
        type: "template",
        templateId: "t",
        variables: { "body.1": "Ana" },
        headerMedia: media,
      },
    ];

    function setupWithTemplate() {
      const context = setup();
      context.addChat(inHours(2));
      context.templates.find.mockResolvedValue(
        makeTemplate({
          components: [
            { type: "HEADER", format: "IMAGE" },
            { type: "BODY", text: "Oi {{1}}" },
          ],
        }),
      );
      return context;
    }

    it.each(messages)("a token needs permission: $type", async (message) => {
      const { execute, outbox } = setupWithTemplate();
      for (const allowMediaUrls of [false, undefined]) {
        await expect(
          execute({ source: "api", message, allowMediaUrls }),
        ).rejects.toMatchObject({
          statusCode: 403,
          code: ErrorCodes.MEDIA_URL_NOT_ALLOWED,
        });
      }
      expect(outbox.enqueue).not.toHaveBeenCalled();

      await execute({ source: "api", message, allowMediaUrls: true });
      expect(outbox.enqueue).toHaveBeenCalledOnce();
    });

    it("the dashboard does not", async () => {
      const { execute, addChat, outbox } = setup();
      addChat(inHours(2));
      await execute({ message: messages[0]! });
      expect(outbox.enqueue).toHaveBeenCalledOnce();
    });

    it("a file the account uploaded needs no permission, and is linked", async () => {
      const { execute, addChat, enqueued } = setup();
      addChat(inHours(2));
      await execute({
        source: "api",
        message: messages[0]!,
        mediaUploadId: "upload-1",
      });
      expect(enqueued()).toMatchObject({
        mediaUploadId: "upload-1",
        hasMedia: true,
      });
    });

    it("an upload is the same request whatever link it was given", async () => {
      const { execute, addChat } = setup();
      addChat(inHours(2));
      const send = (link: string, mediaUploadId: string) =>
        execute({
          message: { type: "image", media: { url: link } },
          mediaUploadId,
        });
      const first = await send("https://s3.test/a?sig=1", "upload-1");
      await expect(
        send("https://s3.test/a?sig=2", "upload-1"),
      ).resolves.toEqual(first);
      await expect(
        send("https://s3.test/a?sig=1", "upload-2"),
      ).rejects.toMatchObject({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT });
    });

    it("an uploaded file is not one", async () => {
      const { execute, addChat, outbox } = setup();
      addChat(inHours(2));
      await execute({
        source: "api",
        message: { type: "image", media: { mediaId: "900" } },
      });
      expect(outbox.enqueue).toHaveBeenCalledOnce();
    });
  });

  describe("an uploaded file", () => {
    const image = {
      type: "image" as const,
      media: { mediaId: "900" },
    };

    it("is only for the device that uploaded it, for 30 days", async () => {
      const { execute, addChat, outbox } = setup();
      addChat(inHours(2));
      outbox.hasMedia.mockResolvedValue(false);
      await expect(execute({ message: image })).rejects.toMatchObject({
        statusCode: 410,
        code: ErrorCodes.MEDIA_UNAVAILABLE,
      });
      expect(outbox.hasMedia).toHaveBeenCalledWith(
        "device-1",
        "900",
        inHours(-30 * 24),
      );
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it("can be gone when the same request is repeated", async () => {
      const { execute, addChat, outbox } = setup();
      addChat(inHours(2));
      const first = await execute({ message: image });
      outbox.hasMedia.mockResolvedValue(false);
      expect(await execute({ message: image })).toEqual(first);
    });

    it("is also checked in the header of a template", async () => {
      const { execute, outbox } = setup();
      outbox.hasMedia.mockResolvedValue(false);
      await expect(
        execute({
          to: { phone: PHONE },
          message: {
            type: "template",
            templateId: "template-1",
            variables: {},
            headerMedia: { mediaId: "900" },
          },
        }),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_UNAVAILABLE });
    });
  });

  describe("the 24-hour window", () => {
    it.each([
      ["never opened", null],
      ["closed", inHours(-1)],
      ["about to close", new Date(NOW.getTime() + 60_000)],
    ])("refuses a text when it is %s", async (_name, windowClosesAt) => {
      const { execute, addChat, outbox, queues } = setup();
      addChat(windowClosesAt);
      await expect(execute()).rejects.toMatchObject({
        statusCode: 409,
        code: ErrorCodes.WINDOW_CLOSED,
      });
      expect(outbox.enqueue).not.toHaveBeenCalled();
      expect(queues.announce).not.toHaveBeenCalled();
    });

    it("accepts one just before that", async () => {
      const { execute, addChat, enqueued } = setup();
      const windowClosesAt = new Date(NOW.getTime() + 60_001);
      addChat(windowClosesAt);
      await execute();
      expect(enqueued().expiresAt).toEqual(windowClosesAt);
    });

    it("a message never waits longer than it may, even with it open", async () => {
      const { execute, addChat, enqueued } = setup({ OUTBOX_TTL_HOURS: 1 });
      addChat(inHours(20));
      await execute();
      expect(enqueued().expiresAt).toEqual(inHours(1));
    });

    it.each([null, inHours(-1), inHours(1)])(
      "does not matter to a template: %s",
      async (windowClosesAt) => {
        const { execute, addChat, templates, enqueued } = setup();
        addChat(windowClosesAt);
        templates.find.mockResolvedValue(makeTemplate());
        await execute({
          message: {
            type: "template",
            templateId: "t",
            variables: { "body.1": "Ana" },
          },
        });
        expect(enqueued().expiresAt).toEqual(inHours(24));
      },
    );
  });

  describe("every kind but a template, outside of the window", () => {
    const media = { mediaId: "900" };
    const kinds: SendOfficialMessageInput["message"][] = [
      { type: "video", media },
      { type: "sticker", media },
      { type: "location", location: { latitude: 1, longitude: 2 } },
      { type: "contacts", contacts: [{ name: "Ana", phones: [PHONE] }] },
      { type: "buttons", text: "Sim?", buttons: [{ id: "y", title: "Sim" }] },
      {
        type: "list",
        text: "Qual?",
        buttonText: "Ver",
        sections: [{ title: "A", rows: [{ id: "1", title: "Um" }] }],
      },
      {
        type: "cta_url",
        text: "Pedido",
        buttonText: "Ver",
        url: "https://x.test/p",
      },
      { type: "reaction", messageId: "message-1", emoji: "👍" },
      { type: "reaction", messageId: "message-1", emoji: "" },
    ];

    it.each(kinds.map((message) => [message.type, message] as const))(
      "refuses a %s before it is saved, or leaves",
      async (_type, message) => {
        const { execute, addChat, conversations, outbox, queues } = setup();
        addChat(inHours(-1));
        conversations.addMessage({
          id: "message-1",
          deviceId: "device-1",
          chatId: "chat-1",
          chatJid: null,
          sentAt: inHours(-2),
        });
        outbox.hasMedia.mockResolvedValue(true);
        await expect(execute({ message })).rejects.toMatchObject({
          statusCode: 409,
          code: ErrorCodes.WINDOW_CLOSED,
        });
        expect(outbox.enqueue).not.toHaveBeenCalled();
        expect(queues.announce).not.toHaveBeenCalled();
      },
    );

    it("a phone without a chat gets none of them either", async () => {
      const { execute, outbox } = setup();
      await expect(
        execute({
          to: { phone: PHONE },
          message: {
            type: "location",
            location: { latitude: 1, longitude: 2 },
          },
        }),
      ).rejects.toMatchObject({ code: ErrorCodes.WINDOW_CLOSED });
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe("the new kinds, for Meta and for the chat", () => {
    it.each<[string, SendOfficialMessageInput["message"], object]>([
      [
        "a video",
        { type: "video", media: { mediaId: "900" }, caption: "Olha" },
        {
          outgoing: { type: "video", video: { id: "900", caption: "Olha" } },
          content: { media: {}, text: "Olha" },
          hasMedia: true,
        },
      ],
      [
        "a sticker",
        { type: "sticker", media: { mediaId: "900" } },
        {
          outgoing: { type: "sticker", sticker: { id: "900" } },
          content: { media: {} },
          hasMedia: true,
        },
      ],
      [
        "contact cards",
        { type: "contacts", contacts: [{ name: "Ana", phones: [PHONE] }] },
        {
          outgoing: {
            type: "contacts",
            contacts: [
              {
                name: { formatted_name: "Ana", first_name: "Ana" },
                phones: [{ phone: `+${PHONE}`, wa_id: PHONE, type: "CELL" }],
              },
            ],
          },
          content: { contacts: [{ name: "Ana", phones: [PHONE] }] },
          hasMedia: false,
        },
      ],
      [
        "buttons",
        { type: "buttons", text: "Sim?", buttons: [{ id: "y", title: "Sim" }] },
        {
          outgoing: {
            type: "interactive",
            interactive: {
              type: "button",
              body: { text: "Sim?" },
              action: {
                buttons: [{ type: "reply", reply: { id: "y", title: "Sim" } }],
              },
            },
          },
          content: {
            text: "Sim?",
            interactive: {
              kind: "buttons",
              buttons: [{ id: "y", title: "Sim" }],
            },
          },
          hasMedia: false,
        },
      ],
    ])("%s", async (_name, message, expected) => {
      const { execute, addChat, outbox, enqueued } = setup();
      addChat(inHours(2));
      outbox.hasMedia.mockResolvedValue(true);
      await execute({ message });
      expect(enqueued()).toMatchObject({ templateId: null, ...expected });
    });

    it("quotes with any of them", async () => {
      const { execute, addChat, conversations, enqueued } = setup();
      addChat(inHours(2));
      conversations.addMessage({
        id: "message-1",
        deviceId: "device-1",
        chatId: "chat-1",
        chatJid: null,
        waMessageId: "wamid.1",
      });
      await execute({
        replyToMessageId: "message-1",
        message: { type: "location", location: { latitude: 1, longitude: 2 } },
      });
      expect(enqueued()).toMatchObject({
        outgoing: {
          type: "location",
          location: { latitude: 1, longitude: 2 },
          context: { message_id: "wamid.1" },
        },
        content: {
          location: { latitude: 1, longitude: 2 },
          quotedWaMessageId: "wamid.1",
        },
      });
    });
  });

  describe("a reaction", () => {
    const react = (emoji = "👍"): Partial<SendOfficialMessageInput> => ({
      message: { type: "reaction", messageId: "message-1", emoji },
    });
    const prepare = (target: Record<string, unknown> = {}) => {
      const context = setup();
      context.addChat(inHours(2));
      context.conversations.addMessage({
        id: "message-1",
        deviceId: "device-1",
        chatId: "chat-1",
        chatJid: null,
        waMessageId: "wamid.in",
        fromMe: false,
        sentAt: inHours(-24),
        ...target,
      });
      return context;
    };

    it.each(["👍", ""])(
      "goes to Meta by the id of its message: %j",
      async (emoji) => {
        const { execute, enqueued } = prepare();
        await execute(react(emoji));
        expect(enqueued()).toMatchObject({
          outgoing: {
            type: "reaction",
            reaction: { message_id: "wamid.in", emoji },
          },
          // Its row is never shown: the reaction is on its target.
          content: {},
          hasMedia: false,
          replyToMessageId: null,
        });
      },
    );

    it("to a message of exactly 30 days", async () => {
      const { execute, outbox } = prepare({ sentAt: inHours(-30 * 24) });
      await execute(react());
      expect(outbox.enqueue).toHaveBeenCalledOnce();
    });

    it.each([
      ["ours: Meta takes none", { fromMe: true }],
      [
        "older than 30 days",
        { sentAt: new Date(NOW.getTime() - 30 * 24 * HOUR_MS - 1) },
      ],
      ["deleted", { deletedAt: inHours(-1) }],
    ])("refuses a message %s", async (_name, target) => {
      const { execute, outbox } = prepare(target);
      await expect(execute(react())).rejects.toMatchObject({
        statusCode: 400,
        code: ErrorCodes.MESSAGE_NOT_REACTABLE,
      });
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it.each([
      ["of another chat", { chatId: "chat-2" }],
      ["of another device", { deviceId: "device-2" }],
      ["that Meta does not have", { waMessageId: null }],
      ["that does not exist", { id: "message-2" }],
    ])("does not find a message %s", async (_name, target) => {
      const { execute, outbox } = prepare(target);
      await expect(execute(react())).rejects.toMatchObject({
        statusCode: 404,
        code: ErrorCodes.MESSAGE_NOT_FOUND,
      });
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it("quotes nothing", async () => {
      const { execute, outbox } = prepare();
      await expect(
        execute({ ...react(), replyToMessageId: "message-1" }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe("templates", () => {
    const message = {
      type: "template",
      templateId: "t-1",
      variables: { "body.1": "Ana" },
    } as const;

    it("is filled in, for Meta and for the chat", async () => {
      const { execute, addChat, templates, enqueued } = setup();
      addChat(null);
      templates.find.mockResolvedValue(makeTemplate({ id: "t-1" }));
      await execute({ message });

      expect(templates.find).toHaveBeenCalledWith("official-account-1", "t-1");
      expect(enqueued()).toMatchObject({
        templateId: "t-1",
        hasMedia: false,
        outgoing: {
          type: "template",
          template: {
            name: "order_update",
            language: { code: "pt_BR" },
            components: [
              { type: "body", parameters: [{ type: "text", text: "Ana" }] },
            ],
          },
        },
        content: { text: "Oi Ana", template: { name: "order_update" } },
      });
    });

    it.each([
      ["that is not of this WABA", null, 404, ErrorCodes.TEMPLATE_NOT_FOUND],
      [
        "that is paused",
        makeTemplate({ status: "PAUSED" }),
        409,
        ErrorCodes.TEMPLATE_NOT_SENDABLE,
      ],
      [
        "that Pingo does not know how to send",
        makeTemplate({ components: [{ type: "CAROUSEL" }] }),
        409,
        ErrorCodes.TEMPLATE_NOT_SENDABLE,
      ],
      [
        "with something missing",
        makeTemplate({ components: [{ type: "BODY", text: "{{1}} {{2}}" }] }),
        400,
        ErrorCodes.TEMPLATE_VARIABLES_INVALID,
      ],
      [
        "with something else",
        makeTemplate({ components: [{ type: "BODY", text: "Oi" }] }),
        400,
        ErrorCodes.TEMPLATE_VARIABLES_INVALID,
      ],
      [
        "without its file",
        makeTemplate({
          components: [
            { type: "HEADER", format: "IMAGE" },
            { type: "BODY", text: "{{1}}" },
          ],
        }),
        400,
        ErrorCodes.TEMPLATE_VARIABLES_INVALID,
      ],
    ])("refuses one %s", async (_name, template, statusCode, code) => {
      const { execute, addChat, templates, outbox } = setup();
      addChat(inHours(2));
      templates.find.mockResolvedValue(template);
      await expect(execute({ message })).rejects.toMatchObject({
        statusCode,
        code,
      });
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe("answers", () => {
    it("says to Meta, and in the chat, what it answers", async () => {
      const { execute, addChat, conversations, enqueued } = setup();
      addChat(inHours(2));
      conversations.addMessage({
        id: "message-1",
        deviceId: "device-1",
        chatId: "chat-1",
        chatJid: null,
        waMessageId: "wamid.1",
      });
      await execute({ replyToMessageId: "message-1" });

      expect(enqueued()).toMatchObject({
        replyToMessageId: "message-1",
        outgoing: { type: "text", context: { message_id: "wamid.1" } },
        content: { text: "oi", quotedWaMessageId: "wamid.1" },
      });
    });

    it.each([
      ["of another chat", { chatId: "chat-2" }],
      ["of another device", { deviceId: "device-2" }],
      ["that Meta does not have yet", { waMessageId: null }],
      ["that does not exist", { id: "message-2" }],
    ])("refuses a message %s", async (_name, overrides) => {
      const { execute, addChat, conversations, outbox } = setup();
      addChat(inHours(2));
      conversations.addMessage({
        id: "message-1",
        deviceId: "device-1",
        chatId: "chat-1",
        chatJid: null,
        ...overrides,
      });
      await expect(
        execute({ replyToMessageId: "message-1" }),
      ).rejects.toMatchObject({
        statusCode: 404,
        code: ErrorCodes.MESSAGE_NOT_FOUND,
      });
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it("somebody without a chat has nothing to answer", async () => {
      const { execute, conversations, templates } = setup();
      conversations.addMessage({
        id: "message-1",
        deviceId: "device-1",
        chatJid: null,
      });
      templates.find.mockResolvedValue(makeTemplate());
      await expect(
        execute({
          to: { phone: PHONE },
          replyToMessageId: "message-1",
          message: {
            type: "template",
            templateId: "t",
            variables: { "body.1": "Ana" },
          },
        }),
      ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
    });
  });

  describe("the same request again", () => {
    it("returns the first one, as it is now, and sends nothing", async () => {
      const { execute, addChat, outbox, queues, saved } = setup();
      addChat(inHours(2));
      const first = await execute();
      saved.set("key-1", { ...saved.get("key-1")!, status: "READ" });

      await expect(execute()).resolves.toEqual({ ...first, status: "READ" });
      expect(outbox.enqueue).toHaveBeenCalledOnce();
      expect(queues.announce).toHaveBeenCalledOnce();
    });

    it("works after the window has closed", async () => {
      const { execute, addChat } = setup();
      addChat(inHours(2));
      const first = await execute();
      vi.setSystemTime(inHours(3));
      await expect(execute()).resolves.toEqual(first);
      await expect(execute({ idempotencyKey: "key-2" })).rejects.toMatchObject({
        code: ErrorCodes.WINDOW_CLOSED,
      });
    });

    it("works after the template is gone", async () => {
      const { execute, addChat, templates } = setup();
      addChat(null);
      const message = {
        type: "template",
        templateId: "t",
        variables: { "body.1": "Ana" },
      } as const;
      templates.find.mockResolvedValueOnce(makeTemplate());
      const first = await execute({ message });
      await expect(execute({ message })).resolves.toEqual(first);
    });

    it("is the same whatever the order of its keys", async () => {
      const { execute, templates, outbox } = setup();
      templates.find.mockResolvedValue(
        makeTemplate({ components: [{ type: "BODY", text: "{{1}} {{2}}" }] }),
      );
      const to = { phone: PHONE };
      await execute({
        to,
        message: {
          type: "template",
          templateId: "t",
          variables: { "body.1": "a", "body.2": "b" },
        },
      });
      await execute({
        message: {
          variables: { "body.2": "b", "body.1": "a" },
          templateId: "t",
          type: "template",
        },
        to,
      });
      expect(outbox.enqueue).toHaveBeenCalledOnce();
    });

    it.each<[string, Partial<SendOfficialMessageInput>]>([
      ["text", { message: { type: "text", text: "tchau" } }],
      ["recipient", { to: { phone: PHONE } }],
      ["answer", { replyToMessageId: "message-1" }],
    ])("with another %s is a conflict", async (_name, change) => {
      const { execute, addChat, outbox } = setup();
      addChat(inHours(2));
      await execute();
      await expect(execute(change)).rejects.toMatchObject({
        statusCode: 409,
        code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT,
      });
      expect(outbox.enqueue).toHaveBeenCalledOnce();
    });

    it("does not tell a limited token about somebody else's message", async () => {
      const { execute, addChat } = setup();
      addChat(inHours(2));
      await execute();
      await expect(
        execute({ source: "api", allowedRecipients: ["5521900000000"] }),
      ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    });

    describe("at the same time", () => {
      it("returns the winner, which was already announced", async () => {
        const { execute, addChat, outbox, queues } = setup();
        addChat(inHours(2));
        outbox.findByIdempotencyKey.mockResolvedValue(null);

        const [first, second] = await Promise.all([execute(), execute()]);
        expect(second).toEqual(first);
        expect(queues.announce).toHaveBeenCalledOnce();
      });

      it("is a conflict when it is different", async () => {
        const { execute, addChat, outbox, queues } = setup();
        addChat(inHours(2));
        outbox.findByIdempotencyKey.mockResolvedValue(null);

        await execute();
        await expect(
          execute({ message: { type: "text", text: "tchau" } }),
        ).rejects.toMatchObject({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT });
        expect(queues.announce).toHaveBeenCalledOnce();
      });
    });
  });
});
