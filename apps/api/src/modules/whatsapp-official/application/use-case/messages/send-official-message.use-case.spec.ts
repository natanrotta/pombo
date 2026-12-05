import { createHash } from "node:crypto";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import type {
  OfficialMessage,
  SentOfficialMessage,
} from "@modules/whatsapp-official/domain/repository/official-sends-repository.interface";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import { officialMediaRef } from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import {
  mockMessageTemplatesRepository,
  mockOfficialSendsRepository,
} from "@modules/whatsapp-official/test/mock-official.repositories";
import {
  makeCredentials,
  makeOfficialMessage,
  makeTemplate,
} from "@modules/whatsapp-official/test/official.factory";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ErrorCodes } from "@shared/error/error-codes";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { fakeContentCipher } from "@test/mocks";
import {
  type SendOfficialMessageInput,
  SendOfficialMessageUseCase,
} from "./send-official-message.use-case";

const NOW = new Date("2025-01-01T12:00:00Z");
const HOUR_MS = 60 * 60 * 1000;
const PHONE = "5511988887777";
const inHours = (hours: number): Date =>
  new Date(NOW.getTime() + hours * HOUR_MS);
const sign = (value: string): string =>
  createHash("sha256").update(value).digest("hex");
/** Meta's file 900, as `POST /media` hands it to the device that uploaded. */
const FILE = officialMediaRef(sign, "device-1", "900");
const STORED_FILE = {
  key: "media/account-1/device-1/copy-1",
  mimeType: "image/png",
  sizeBytes: 3,
};

function setup(config: Partial<AppConfig> = {}) {
  const context = makeOfficialContext(config);
  const meta = { send: vi.spyOn(context.meta, "send") };
  const conversations = new InMemoryConversationsRepository();
  const outbox = mockOfficialSendsRepository();
  const templates = mockMessageTemplatesRepository();
  context.accounts.findCredentials.mockResolvedValue(makeCredentials());

  // Like the database: one message per key, which each step changes.
  const saved = new Map<string, OfficialMessage>();
  const change = (id: string, changes: Partial<OfficialMessage>): void => {
    for (const [key, message] of saved) {
      if (message.id === id) saved.set(key, { ...message, ...changes });
    }
  };
  outbox.findByIdempotencyKey.mockImplementation(
    async (_deviceId, key) => saved.get(key) ?? null,
  );
  outbox.findById.mockImplementation(
    async (_accountId, id) =>
      [...saved.values()].find((message) => message.id === id) ?? null,
  );
  outbox.begin.mockImplementation(async (data) => {
    const previous = saved.get(data.idempotencyKey);
    if (previous) return { message: previous, isNew: false, to: null };
    const message = makeOfficialMessage({
      chatId: "chatId" in data.to ? data.to.chatId : "chat-new",
      requestHash: data.requestHash,
    });
    saved.set(data.idempotencyKey, message);
    return { message, isNew: true, to: { phone: PHONE, bsuid: null } };
  });
  outbox.complete.mockImplementation(async ({ id }) =>
    change(id, { status: "SERVER_ACK" }),
  );
  outbox.fail.mockImplementation(async ({ id }, error) =>
    change(id, {
      status: "FAILED",
      error: { ...error, action: null },
    }),
  );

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
    context.meta,
    { ...fakeContentCipher(), fingerprint: sign },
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
    expect(outbox.begin).toHaveBeenCalledOnce();
    return outbox.begin.mock.calls[0]![0];
  };
  const resend = (
    input: Partial<Parameters<typeof sut.resend>[0]> = {},
  ): ReturnType<typeof sut.resend> =>
    sut.resend({
      accountId: "account-1",
      deviceId: "device-1",
      messageId: "failed-1",
      idempotencyKey: "again-1",
      source: "dashboard",
      userId: "user-1",
      ...input,
    });
  return {
    ...context,
    conversations,
    outbox,
    templates,
    meta,
    saved,
    addChat,
    execute,
    enqueued,
    resend,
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
      expect(outbox.begin).toHaveBeenCalledOnce();
    });

    it("refuses the answer when there is a newer one, or it is not in the chat", async () => {
      const { execute, add, outbox } = prepare();
      const lastMessageId = add(1);
      add(2);
      await expect(execute({ lastMessageId })).rejects.toMatchObject(changed);
      await expect(execute({ lastMessageId: "another" })).rejects.toMatchObject(
        changed,
      );
      expect(outbox.begin).not.toHaveBeenCalled();
    });

    it("does not refuse a repeated request, whose own message is newer", async () => {
      const { execute, add } = prepare();
      const lastMessageId = add(1);
      const first = await execute({ lastMessageId });
      add(2);
      expect(await execute({ lastMessageId })).toEqual(first);
    });
  });

  it("saves the message, asks Meta, and only then says that Meta took it", async () => {
    const { execute, addChat, outbox, meta, enqueued } = setup();
    addChat(inHours(2));

    const result = await execute();

    expect(result).toEqual({
      messageId: expect.any(String) as string,
      chatId: "chat-1",
      status: "SERVER_ACK",
    });
    // Saved before Meta is asked, and Meta's answer saved after.
    const order = [outbox.begin, meta.send, outbox.complete].map(
      (step) => vi.mocked(step).mock.invocationCallOrder[0],
    );
    expect(order).toEqual([...order].sort((a, b) => a! - b!));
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
      media: null,
      now: NOW,
    });
    // To the chat's person, with the message's id as the reference that
    // comes back in every status.
    expect(meta.send).toHaveBeenCalledExactlyOnceWith(
      "meta-token",
      "200",
      { phone: PHONE },
      { type: "text", text: { body: "oi", preview_url: true } },
      result.messageId,
    );
    expect(outbox.complete).toHaveBeenCalledExactlyOnceWith(
      {
        id: result.messageId,
        accountId: "account-1",
        deviceId: "device-1",
        outgoing: { type: "text", text: { body: "oi", preview_url: true } },
      },
      { waMessageId: "wamid.sent", phone: PHONE, bsuid: "BR.1" },
    );
    expect(outbox.fail).not.toHaveBeenCalled();
  });

  describe("when Meta does not take it", () => {
    it("a refusal fails the message, answers 422 and names it", async () => {
      const { execute, addChat, outbox, meta } = setup();
      addChat(inHours(2));
      meta.send.mockRejectedValue(new MetaApiError(131026, "not reachable"));

      const error = await execute().catch((raised: unknown) => raised);

      const [send, failure, askedAt] = outbox.fail.mock.calls[0]!;
      expect(failure).toMatchObject({
        code: 131026,
        reason: "recipient_unavailable",
        details: "not reachable",
      });
      expect(askedAt).toEqual(NOW);
      expect(error).toMatchObject({
        statusCode: 422,
        code: ErrorCodes.META_REQUEST_FAILED,
        details: {
          messageId: send.id,
          chatId: "chat-1",
          error: { reason: "recipient_unavailable", code: 131026 },
        },
      });
      expect(outbox.complete).not.toHaveBeenCalled();
      // Nothing tries again: Meta was asked once.
      expect(meta.send).toHaveBeenCalledOnce();
    });

    it.each([true, false])(
      "no answer (it may have arrived: %s) fails it too, with 503, and is never sent again",
      async (mayHaveArrived) => {
        const { execute, addChat, outbox, meta } = setup();
        addChat(inHours(2));
        meta.send.mockRejectedValue(new MetaUnreachableError(mayHaveArrived));

        await expect(execute()).rejects.toMatchObject({
          statusCode: 503,
          code: ErrorCodes.META_UNAVAILABLE,
          details: {
            messageId: expect.any(String) as string,
            error: { reason: "meta_unavailable", code: null },
          },
        });
        expect(outbox.fail.mock.calls[0]![1]).toMatchObject({
          code: null,
          reason: "meta_unavailable",
          details: null,
        });
        expect(meta.send).toHaveBeenCalledOnce();
      },
    );

    it("an error that Meta says may be retried is not retried either", async () => {
      const { execute, addChat, outbox, meta } = setup();
      addChat(inHours(2));
      meta.send.mockRejectedValue(new MetaApiError(130429, null));
      await expect(execute()).rejects.toMatchObject({ statusCode: 422 });
      expect(meta.send).toHaveBeenCalledOnce();
      expect(outbox.fail).toHaveBeenCalledOnce();
    });

    it("the same key answers with the same failure, and asks Meta nothing", async () => {
      const { execute, addChat, meta } = setup();
      addChat(inHours(2));
      meta.send.mockRejectedValueOnce(new MetaApiError(131026, null));
      const first = await execute().catch((raised: unknown) => raised);
      const second = await execute().catch((raised: unknown) => raised);
      expect(second).toMatchObject({
        statusCode: 422,
        code: ErrorCodes.META_REQUEST_FAILED,
        details: (first as { details: unknown }).details,
      });
      expect(meta.send).toHaveBeenCalledOnce();
    });

    it("a fault of ours fails the message and is raised as it is", async () => {
      const { execute, addChat, outbox, meta } = setup();
      addChat(inHours(2));
      const fault = new TypeError("boom");
      meta.send.mockRejectedValue(fault);
      await expect(execute()).rejects.toBe(fault);
      expect(outbox.fail.mock.calls[0]![1]).toMatchObject({
        code: null,
        reason: "unknown_error",
        details: null,
      });
    });

    it("what Meta took is not failed when saving that fails", async () => {
      const { execute, addChat, outbox } = setup();
      addChat(inHours(2));
      outbox.complete.mockRejectedValue(new Error("no database"));
      await expect(execute()).rejects.toThrow("no database");
      expect(outbox.fail).not.toHaveBeenCalled();
    });

    it("a chat that has nobody to send to fails without asking Meta", async () => {
      const { execute, addChat, outbox, meta } = setup();
      addChat(inHours(2));
      outbox.begin.mockImplementationOnce(async (data) => ({
        message: makeOfficialMessage({ requestHash: data.requestHash }),
        isNew: true,
        to: { phone: null, bsuid: null },
      }));
      await expect(execute()).rejects.toMatchObject({ statusCode: 422 });
      expect(outbox.fail.mock.calls[0]![1]).toMatchObject({
        reason: "unreadable",
      });
      expect(meta.send).not.toHaveBeenCalled();
    });
  });

  describe("sending again one that failed", () => {
    const failed = (
      overrides: Partial<SentOfficialMessage> = {},
    ): SentOfficialMessage => ({
      id: "failed-1",
      chatId: "chat-1",
      status: "FAILED",
      contentType: "text",
      outgoing: { type: "text", text: { body: "oi", preview_url: true } },
      content: { text: "oi" },
      hasMedia: false,
      media: null,
      templateId: null,
      replyToMessageId: "quoted-1",
      ...overrides,
    });

    it("saves a new message with what the old one sent, and asks Meta", async () => {
      const { resend, addChat, outbox, meta, enqueued } = setup();
      addChat(inHours(2));
      outbox.findSent.mockResolvedValue(failed());

      const result = await resend();

      expect(outbox.findSent).toHaveBeenCalledWith(
        "account-1",
        "device-1",
        "failed-1",
      );
      expect(result).toMatchObject({ chatId: "chat-1", status: "SERVER_ACK" });
      expect(result.messageId).not.toBe("failed-1");
      expect(enqueued()).toEqual({
        accountId: "account-1",
        deviceId: "device-1",
        to: { chatId: "chat-1" },
        idempotencyKey: "again-1",
        requestHash: expect.any(String) as string,
        source: "dashboard",
        sentByUserId: "user-1",
        outgoing: { type: "text", text: { body: "oi", preview_url: true } },
        content: { text: "oi" },
        hasMedia: false,
        media: null,
        templateId: null,
        replyToMessageId: "quoted-1",
        now: NOW,
      });
      expect(meta.send).toHaveBeenCalledOnce();
    });

    it.each([
      ["is not of this device", null],
      ["did not fail", failed({ status: "SERVER_ACK" })],
      ["is still being sent", failed({ status: "PENDING" })],
      ["no longer has what it sent", failed({ outgoing: null })],
    ])("refuses one that %s", async (_name, original) => {
      const { resend, addChat, outbox, meta } = setup();
      addChat(inHours(2));
      outbox.findSent.mockResolvedValue(original);
      await expect(resend()).rejects.toMatchObject(
        original === null
          ? { statusCode: 404, code: ErrorCodes.MESSAGE_NOT_FOUND }
          : { statusCode: 409, code: ErrorCodes.MESSAGE_NOT_RESENDABLE },
      );
      expect(outbox.begin).not.toHaveBeenCalled();
      expect(meta.send).not.toHaveBeenCalled();
    });

    it("refuses anything but a template once the window closed", async () => {
      const { resend, addChat, outbox, templates } = setup();
      addChat(inHours(-1));
      outbox.findSent.mockResolvedValue(failed());
      await expect(resend()).rejects.toMatchObject({
        code: ErrorCodes.WINDOW_CLOSED,
      });

      templates.find.mockResolvedValue(makeTemplate());
      outbox.findSent.mockResolvedValue(
        failed({
          contentType: "template",
          outgoing: { type: "template" },
          templateId: "t-1",
        }),
      );
      await expect(resend()).resolves.toMatchObject({ status: "SERVER_ACK" });
    });

    it("a token limited to other people may not send it again", async () => {
      const { resend, addChat, outbox } = setup();
      addChat(inHours(2));
      outbox.findSent.mockResolvedValue(failed());
      await expect(
        resend({ source: "api", allowedRecipients: ["5521900000000"] }),
      ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
      expect(outbox.begin).not.toHaveBeenCalled();
    });

    it("the same key sends it again only once", async () => {
      const { resend, addChat, outbox, meta } = setup();
      addChat(inHours(2));
      outbox.findSent.mockResolvedValue(failed());
      const first = await resend();
      await expect(resend()).resolves.toEqual(first);
      expect(meta.send).toHaveBeenCalledOnce();
      // The key of another message's resend is a conflict.
      await expect(resend({ messageId: "failed-2" })).rejects.toMatchObject({
        code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT,
      });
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
        media: { mediaId: FILE },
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
      expect(outbox.begin).not.toHaveBeenCalled();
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
      const { execute, templates, enqueued, outbox, meta } = setup();
      const to = { phone: PHONE };
      await expect(execute({ to })).rejects.toMatchObject({
        statusCode: 409,
        code: ErrorCodes.WINDOW_CLOSED,
      });
      expect(outbox.begin).not.toHaveBeenCalled();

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
      expect(meta.send).toHaveBeenCalledOnce();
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
      expect(outbox.begin).not.toHaveBeenCalled();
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
        expect(outbox.begin).not.toHaveBeenCalled();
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
      expect(outbox.begin).not.toHaveBeenCalled();

      await execute({ source: "api", message, allowMediaUrls: true });
      expect(outbox.begin).toHaveBeenCalledOnce();
    });

    it("the dashboard does not", async () => {
      const { execute, addChat, outbox } = setup();
      addChat(inHours(2));
      await execute({ message: messages[0]! });
      expect(outbox.begin).toHaveBeenCalledOnce();
    });

    it("a file the account uploaded needs no permission, and is linked", async () => {
      const { execute, addChat, enqueued } = setup();
      addChat(inHours(2));
      await execute({
        source: "api",
        message: messages[0]!,
        mediaUploadId: "upload-1",
        mediaFile: STORED_FILE,
      });
      expect(enqueued()).toMatchObject({
        media: STORED_FILE,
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
        message: { type: "image", media: { mediaId: FILE } },
      });
      expect(outbox.begin).toHaveBeenCalledOnce();
    });
  });

  describe("an uploaded file", () => {
    const image = {
      type: "image" as const,
      media: { mediaId: FILE },
    };

    it.each([
      ["of another device", officialMediaRef(sign, "device-2", "900")],
      ["with no signature", "900"],
      ["with the signature of another file", FILE.replace("900.", "901.")],
    ])(
      "is only for the device that uploaded it: %s",
      async (_name, mediaId) => {
        const { execute, addChat, outbox, meta } = setup();
        addChat(inHours(2));
        await expect(
          execute({ message: { type: "image", media: { mediaId } } }),
        ).rejects.toMatchObject({
          statusCode: 410,
          code: ErrorCodes.MEDIA_UNAVAILABLE,
        });
        expect(outbox.begin).not.toHaveBeenCalled();
        expect(meta.send).not.toHaveBeenCalled();
      },
    );

    it("leaves with Meta's id, without the signature", async () => {
      const { execute, addChat, enqueued } = setup();
      addChat(inHours(2));
      await execute({ message: image });
      expect(enqueued()).toMatchObject({
        outgoing: { type: "image", image: { id: "900" } },
      });
    });

    it("is also checked in the header of a template", async () => {
      const { execute, outbox } = setup();
      await expect(
        execute({
          to: { phone: PHONE },
          message: {
            type: "template",
            templateId: "template-1",
            variables: {},
            headerMedia: { mediaId: officialMediaRef(sign, "device-2", "900") },
          },
        }),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_UNAVAILABLE });
      expect(outbox.begin).not.toHaveBeenCalled();
    });
  });

  describe("the 24-hour window", () => {
    it.each([
      ["never opened", null],
      ["closed", inHours(-1)],
      ["about to close", new Date(NOW.getTime() + 60_000)],
    ])("refuses a text when it is %s", async (_name, windowClosesAt) => {
      const { execute, addChat, outbox, meta } = setup();
      addChat(windowClosesAt);
      await expect(execute()).rejects.toMatchObject({
        statusCode: 409,
        code: ErrorCodes.WINDOW_CLOSED,
      });
      expect(outbox.begin).not.toHaveBeenCalled();
      expect(meta.send).not.toHaveBeenCalled();
    });

    it("accepts one just before that", async () => {
      const { execute, addChat, meta } = setup();
      addChat(new Date(NOW.getTime() + 60_001));
      await execute();
      expect(meta.send).toHaveBeenCalledOnce();
    });

    it.each([null, inHours(-1), inHours(1)])(
      "does not matter to a template: %s",
      async (windowClosesAt) => {
        const { execute, addChat, templates, meta } = setup();
        addChat(windowClosesAt);
        templates.find.mockResolvedValue(makeTemplate());
        await execute({
          message: {
            type: "template",
            templateId: "t",
            variables: { "body.1": "Ana" },
          },
        });
        expect(meta.send).toHaveBeenCalledOnce();
      },
    );
  });

  describe("every kind but a template, outside of the window", () => {
    const media = { mediaId: FILE };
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
        const { execute, addChat, conversations, outbox, meta } = setup();
        addChat(inHours(-1));
        conversations.addMessage({
          id: "message-1",
          deviceId: "device-1",
          chatId: "chat-1",
          chatJid: null,
          sentAt: inHours(-2),
        });
        await expect(execute({ message })).rejects.toMatchObject({
          statusCode: 409,
          code: ErrorCodes.WINDOW_CLOSED,
        });
        expect(outbox.begin).not.toHaveBeenCalled();
        expect(meta.send).not.toHaveBeenCalled();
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
      expect(outbox.begin).not.toHaveBeenCalled();
    });
  });

  describe("the new kinds, for Meta and for the chat", () => {
    it.each<[string, SendOfficialMessageInput["message"], object]>([
      [
        "a video",
        { type: "video", media: { mediaId: FILE }, caption: "Olha" },
        {
          outgoing: { type: "video", video: { id: "900", caption: "Olha" } },
          content: { media: {}, text: "Olha" },
          hasMedia: true,
        },
      ],
      [
        "a sticker",
        { type: "sticker", media: { mediaId: FILE } },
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
      const { execute, addChat, enqueued } = setup();
      addChat(inHours(2));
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
      expect(outbox.begin).toHaveBeenCalledOnce();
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
      expect(outbox.begin).not.toHaveBeenCalled();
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
      expect(outbox.begin).not.toHaveBeenCalled();
    });

    it("quotes nothing", async () => {
      const { execute, outbox } = prepare();
      await expect(
        execute({ ...react(), replyToMessageId: "message-1" }),
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(outbox.begin).not.toHaveBeenCalled();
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
      expect(outbox.begin).not.toHaveBeenCalled();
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
      expect(outbox.begin).not.toHaveBeenCalled();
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
      const { execute, addChat, outbox, meta, saved } = setup();
      addChat(inHours(2));
      const first = await execute();
      saved.set("key-1", { ...saved.get("key-1")!, status: "READ" });

      await expect(execute()).resolves.toEqual({ ...first, status: "READ" });
      expect(outbox.begin).toHaveBeenCalledOnce();
      expect(meta.send).toHaveBeenCalledOnce();
    });

    it("one that another request is still sending answers PENDING, and asks Meta nothing", async () => {
      const { execute, addChat, meta, saved } = setup();
      addChat(inHours(2));
      const first = await execute();
      saved.set("key-1", { ...saved.get("key-1")!, status: "PENDING" });
      await expect(execute()).resolves.toEqual({ ...first, status: "PENDING" });
      expect(meta.send).toHaveBeenCalledOnce();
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
      expect(outbox.begin).toHaveBeenCalledOnce();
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
      expect(outbox.begin).toHaveBeenCalledOnce();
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
      it("returns the winner, and Meta is asked once", async () => {
        const { execute, addChat, outbox, meta } = setup();
        addChat(inHours(2));
        outbox.findByIdempotencyKey.mockResolvedValue(null);

        const [first, second] = await Promise.all([execute(), execute()]);
        // The loser sees it as it was when it lost: still being sent.
        expect(second).toEqual({ ...first, status: "PENDING" });
        expect(meta.send).toHaveBeenCalledOnce();
      });

      it("is a conflict when it is different", async () => {
        const { execute, addChat, outbox, meta } = setup();
        addChat(inHours(2));
        outbox.findByIdempotencyKey.mockResolvedValue(null);

        await execute();
        await expect(
          execute({ message: { type: "text", text: "tchau" } }),
        ).rejects.toMatchObject({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT });
        expect(meta.send).toHaveBeenCalledOnce();
      });
    });
  });
});
