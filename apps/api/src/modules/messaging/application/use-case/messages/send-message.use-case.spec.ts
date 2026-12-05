import type { MessageSource } from "@pingo/shared-types";
import {
  SendMessageUseCase,
  type SendMessageInput,
} from "./send-message.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { FakeWhatsAppGateway } from "@modules/devices/test/fake-whatsapp.gateway";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { InMemoryOutboxRepository } from "@modules/messaging/test/in-memory-outbox.repository";
import { fakeContentCipher, mockAppConfig } from "@test/mocks";
import { ServiceUnavailableError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

describe("SendMessageUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let conversations: InMemoryConversationsRepository;
  let outbox: InMemoryOutboxRepository;
  let gateway: FakeWhatsAppGateway;
  let sut: SendMessageUseCase;
  let deviceId: string;
  let keys: number;

  const send = (overrides: Partial<SendMessageInput> = {}) =>
    sut.execute({
      accountId: "a",
      deviceId,
      recipient: { chatJid: "ana@lid" },
      message: { type: "text", text: "oi" },
      idempotencyKey: `key-${++keys}`,
      source: "mcp",
      ...overrides,
    });
  const text = (value: string) => ({ type: "text", text: value }) as const;

  beforeEach(() => {
    keys = 0;
    devices = new InMemoryDevicesRepository();
    conversations = new InMemoryConversationsRepository("a");
    outbox = new InMemoryOutboxRepository();
    gateway = new FakeWhatsAppGateway();
    sut = new SendMessageUseCase(
      devices,
      conversations,
      outbox,
      gateway,
      fakeContentCipher(),
      mockAppConfig({ FIRST_CONTACTS_PER_DAY: 2, OUTBOX_TTL_HOURS: 1 }),
    );
    deviceId = devices.seed({ accountId: "a", status: "CONNECTED" }).id;
    outbox.accountOf.set(deviceId, "a");
    conversations.addChat({
      deviceId,
      jid: "ana@lid",
      phone: "5511999990000",
      name: "Ana",
    });
  });

  it("queues the message with a deadline and says who gets it", async () => {
    const before = Date.now();
    const result = await send();

    expect(result).toMatchObject({
      status: "PENDING",
      recipient: { jid: "ana@lid", phone: "5511999990000", name: "Ana" },
    });
    const [row] = outbox.all();
    expect(row).toMatchObject({
      id: result.messageId,
      toJid: "ana@lid",
      type: "text",
      content: { text: "oi" },
      source: "mcp",
      isFirstContact: false,
    });
    expect(row!.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 3_600_000);
  });

  it("says which user sent it from the dashboard", async () => {
    await send({ source: "dashboard", userId: "user-1" });
    await send();
    expect(outbox.all()).toMatchObject([
      { source: "dashboard", sentByUserId: "user-1" },
      { source: "mcp", sentByUserId: null },
    ]);
  });

  it("never sends through an official device", async () => {
    const official = devices.seedOfficial({ accountId: "a" });
    await expect(send({ deviceId: official.id })).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_TYPE_MISMATCH,
    });
    expect(outbox.all()).toEqual([]);
  });

  it("never sends through another account's device", async () => {
    await expect(send({ accountId: "b" })).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect(outbox.all()).toEqual([]);
  });

  describe("files from a URL", () => {
    const image = (media: string) => ({ type: "image", media }) as const;

    it.each(["api", "mcp"] as const)(
      "an %s token needs a permission of its own",
      async (source) => {
        for (const url of ["https://e.com/?d=secret", "HTTP://e.com/a"]) {
          await expect(
            send({ source, message: image(url) }),
          ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_URL_NOT_ALLOWED });
        }
        expect(outbox.all()).toEqual([]);
        await send({
          source,
          message: image("https://e.com/a"),
          allowMediaUrls: true,
        });
        await send({ source, message: image("aGVsbG8=") });
        expect(outbox.all()).toHaveLength(2);
      },
    );

    it("a person in the dashboard does not", async () => {
      await send({ source: "dashboard", message: image("https://e.com/a") });
      expect(outbox.all()).toHaveLength(1);
    });

    const FILE = {
      key: "media/account-1/device-1/copy-1",
      mimeType: "image/png",
      sizeBytes: 3,
    };
    const upload = (link: string, uploadId: string) =>
      ({ type: "image", media: link, uploadId, file: FILE }) as const;

    it("our link to an upload of the account needs no permission, and is linked", async () => {
      const enqueue = vi.spyOn(outbox, "enqueue");
      await send({
        source: "api",
        message: upload("https://s3.test/a?sig=1", "upload-1"),
      });
      expect(enqueue).toHaveBeenCalledWith(
        expect.objectContaining({ media: FILE }),
      );
      await send({ source: "api" });
      expect(enqueue).toHaveBeenLastCalledWith(
        expect.objectContaining({ media: null }),
      );
    });

    it("an upload is the same request whatever link it was given", async () => {
      const first = await send({
        idempotencyKey: "k",
        message: upload("https://s3.test/a?sig=1", "upload-1"),
      });
      const again = await send({
        idempotencyKey: "k",
        message: upload("https://s3.test/a?sig=2", "upload-1"),
      });
      expect(again.messageId).toBe(first.messageId);
      await expect(
        send({
          idempotencyKey: "k",
          message: upload("https://s3.test/a?sig=1", "upload-2"),
        }),
      ).rejects.toMatchObject({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT });
    });
  });

  describe("idempotency", () => {
    it("replays with the current status, even if it could not be sent now", async () => {
      const first = await send({ idempotencyKey: "k" });
      outbox.patch(first.messageId, { status: "READ" });
      devices.patch(deviceId, { status: "BANNED" });

      const replay = await send({
        idempotencyKey: "k",
        allowedRecipients: ["ana@lid"],
      });

      expect(replay).toEqual({ ...first, status: "READ" });
      expect(outbox.all()).toHaveLength(1);
      expect(gateway.calls).toEqual([]);
    });

    it("does not tell a limited token about somebody else's send", async () => {
      await send({ idempotencyKey: "k" });
      await expect(
        send({ idempotencyKey: "k", allowedRecipients: ["nobody@lid"] }),
      ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
    });

    it.each(["", "k".repeat(201)])("refuses a key of a bad size", async (k) => {
      await expect(send({ idempotencyKey: k })).rejects.toMatchObject({
        code: ErrorCodes.BAD_REQUEST,
      });
    });

    it("the same phone in another mask is the same request", async () => {
      const request = { idempotencyKey: "k" };
      const first = await send({
        ...request,
        recipient: { phone: "+55 (11) 99999-0000" },
      });
      const second = await send({
        ...request,
        recipient: { phone: "5511999990000" },
      });
      expect(second.messageId).toBe(first.messageId);
    });

    it.each<[string, Partial<SendMessageInput>]>([
      ["text", { message: text("outro") }],
      ["recipient", { recipient: { phone: "5511888880000" } }],
      [
        "kind",
        { message: { type: "image", media: "aGVsbG8=", caption: "oi" } },
      ],
    ])("refuses a key reused with another %s", async (_what, change) => {
      await send({ idempotencyKey: "k" });
      await expect(
        send({ idempotencyKey: "k", ...change }),
      ).rejects.toMatchObject({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT });
      expect(outbox.all()).toHaveLength(1);
    });

    it("losing a race to the same request returns the winner", async () => {
      const winner = await send({ idempotencyKey: "k" });
      // The winner was not there yet when this request looked.
      vi.spyOn(outbox, "findByIdempotencyKey").mockResolvedValueOnce(null);
      expect((await send({ idempotencyKey: "k" })).messageId).toBe(
        winner.messageId,
      );
    });

    it("losing a race to a different request is a conflict", async () => {
      await send({ idempotencyKey: "k" });
      vi.spyOn(outbox, "findByIdempotencyKey").mockResolvedValueOnce(null);
      await expect(
        send({ idempotencyKey: "k", message: text("outro") }),
      ).rejects.toMatchObject({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT });
    });
  });

  describe("recipient", () => {
    it("a known phone uses its chat, without asking WhatsApp", async () => {
      const result = await send({ recipient: { phone: "+55 11 99999-0000" } });
      expect(result.recipient.jid).toBe("ana@lid");
      expect(gateway.calls).toEqual([]);
    });

    it("uses the number WhatsApp knows, and its existing chat", async () => {
      // Typed with the ninth digit, registered without it.
      gateway.recipients.set("5551988887777", {
        jid: "ana@lid",
        phone: "555188887777",
      });
      const result = await send({ recipient: { phone: "5551988887777" } });
      expect(result.recipient).toMatchObject({ jid: "ana@lid", name: "Ana" });
      expect(outbox.all()[0]!.isFirstContact).toBe(false);
    });

    it("refuses a number that is not on WhatsApp", async () => {
      await expect(
        send({ recipient: { phone: "5511000000000" } }),
      ).rejects.toMatchObject({ code: ErrorCodes.NUMBER_NOT_ON_WHATSAPP });
    });

    it.each<[string, () => void]>([
      ["offline", () => devices.patch(deviceId, { status: "DISCONNECTED" })],
      ["turned off", () => (gateway.enabled = false)],
    ])("queues an unknown number while WhatsApp is %s", async (_why, set) => {
      set();
      const result = await send({ recipient: { phone: "5511777770000" } });
      expect(result.recipient).toEqual({
        jid: "5511777770000@s.whatsapp.net",
        phone: "5511777770000",
        name: null,
      });
      expect(outbox.all()[0]!.isFirstContact).toBe(true);
      expect(gateway.calls).toEqual([]);
    });

    it("queues nothing when the connector fails to resolve it", async () => {
      gateway.failure = new ServiceUnavailableError("down");
      await expect(
        send({ recipient: { phone: "5511777770000" } }),
      ).rejects.toBe(gateway.failure);
      expect(outbox.all()).toEqual([]);
    });

    it("refuses a person's id that is not a chat, but allows a new group", async () => {
      await expect(
        send({ recipient: { chatJid: "stranger@lid" } }),
      ).rejects.toMatchObject({ code: ErrorCodes.CHAT_NOT_FOUND });

      await send({ recipient: { chatJid: "1@g.us" } });
      expect(outbox.all()[0]).toMatchObject({
        toJid: "1@g.us",
        isFirstContact: false,
      });
    });

    it("does not see another device's chat", async () => {
      conversations.addChat({ deviceId: "another", jid: "eve@lid" });
      await expect(
        send({ recipient: { chatJid: "eve@lid" } }),
      ).rejects.toMatchObject({ code: ErrorCodes.CHAT_NOT_FOUND });
    });
  });

  describe("allowed recipients", () => {
    it.each(["ana@lid", "5511999990000"])("allows %s", async (allowed) => {
      const result = await send({ allowedRecipients: ["x@lid", allowed] });
      expect(result.status).toBe("PENDING");
    });

    it("allows the form that was typed, when WhatsApp uses another", async () => {
      gateway.recipients.set("5551988887777", {
        jid: "bia@lid",
        phone: "555188887777",
      });
      await expect(
        send({
          recipient: { phone: "5551988887777" },
          allowedRecipients: ["5551988887777"],
        }),
      ).resolves.toMatchObject({ status: "PENDING" });
    });

    it("does not ask WhatsApp about somebody it cannot write to", async () => {
      await expect(
        send({
          recipient: { phone: "5511777770000" },
          allowedRecipients: ["ana@lid"],
        }),
      ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
      expect(gateway.calls).toEqual([]);
    });

    it("refuses everybody else, groups included", async () => {
      for (const chatJid of ["ana@lid", "1@g.us"]) {
        await expect(
          send({ recipient: { chatJid }, allowedRecipients: ["551188"] }),
        ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
      }
      expect(outbox.all()).toEqual([]);
    });
  });

  describe("first contacts", () => {
    const stranger = (n: number) => {
      const phone = `551170000000${n}`;
      gateway.recipients.set(phone, { jid: `s${n}@lid`, phone });
      return { recipient: { phone } };
    };

    it("stops at the daily limit, counting people and not messages", async () => {
      await send(stranger(1));
      await send(stranger(1));
      await send(stranger(2));
      await expect(send(stranger(3))).rejects.toMatchObject({
        code: ErrorCodes.FIRST_CONTACT_LIMIT,
        statusCode: 429,
      });
      await expect(send(stranger(2))).resolves.toBeDefined();
      await expect(send()).resolves.toBeDefined(); // a known contact
    });

    it("a chat where only we wrote is still a first contact", async () => {
      conversations.addChat({
        deviceId,
        jid: "cold@lid",
        lastInboundAt: null,
      });
      await send({ recipient: { chatJid: "cold@lid" } });
      expect(outbox.all()[0]!.isFirstContact).toBe(true);
    });

    it("are refused while WhatsApp restricts them; answers are not", async () => {
      devices.patch(deviceId, {
        outreachPausedUntil: new Date(Date.now() + 60_000),
      });
      await expect(send(stranger(1))).rejects.toMatchObject({
        code: ErrorCodes.OUTREACH_PAUSED,
      });
      await expect(send()).resolves.toBeDefined();

      devices.patch(deviceId, {
        outreachPausedUntil: new Date(Date.now() - 1),
      });
      await expect(send(stranger(1))).resolves.toBeDefined();
    });
  });

  it.each<MessageSource>(["mcp", "api", "dashboard"])(
    "a send from %s is queued at once",
    async (source) => {
      expect((await send({ source })).status).toBe("PENDING");
    },
  );

  describe("the last message the caller read", () => {
    const say = (
      overrides: Partial<Parameters<typeof conversations.addMessage>[0]> = {},
    ) =>
      conversations.addMessage({ deviceId, chatJid: "ana@lid", ...overrides });

    it("sends when it is the newest one", async () => {
      say();
      const { id } = say();
      await send({ lastMessageId: id });
      expect(outbox.all()).toHaveLength(1);
    });

    it.each([
      ["them", false],
      ["us", true],
    ])("refuses when there is a newer one from %s", async (_who, fromMe) => {
      const { id } = say();
      say({ fromMe });
      await expect(send({ lastMessageId: id })).rejects.toMatchObject({
        statusCode: 409,
        code: ErrorCodes.CHAT_CHANGED,
      });
      expect(outbox.all()).toEqual([]);
    });

    it("refuses an unknown one, or one of another chat", async () => {
      say();
      const other = say({ chatJid: "bia@lid" });
      for (const lastMessageId of ["unknown", other.id]) {
        await expect(send({ lastMessageId })).rejects.toMatchObject({
          code: ErrorCodes.CHAT_CHANGED,
        });
      }
    });

    it("refuses it for who has no chat yet", async () => {
      const { id } = say();
      const phone = "5511988887777";
      gateway.recipients.set(phone, { jid: "new@lid", phone });
      await expect(
        send({ recipient: { phone }, lastMessageId: id }),
      ).rejects.toMatchObject({ code: ErrorCodes.CHAT_CHANGED });
      expect(outbox.all()).toEqual([]);
    });

    it("a replay works even if the chat changed", async () => {
      const { id } = say();
      const first = await send({ idempotencyKey: "same", lastMessageId: id });
      say();
      expect(
        await send({ idempotencyKey: "same", lastMessageId: id }),
      ).toMatchObject({ messageId: first.messageId });
    });
  });

  describe("references to other messages", () => {
    const messages = (id: string): SendMessageInput["message"][] => [
      { type: "text", text: "oi", quotedMessageId: id },
      { type: "image", media: "aGVsbG8=", quotedMessageId: id },
      { type: "reaction", emoji: "👍", targetMessageId: id },
      {
        type: "location",
        location: { latitude: 1, longitude: 2 },
        quotedMessageId: id,
      },
    ];

    it("accepts a message of the same chat", async () => {
      const { id } = conversations.addMessage({ deviceId, chatJid: "ana@lid" });
      for (const message of messages(id)) {
        await expect(send({ message })).resolves.toBeDefined();
      }
    });

    it("never carries a message of one chat into another", async () => {
      const elsewhere = [
        conversations.addMessage({ deviceId, chatJid: "beto@lid" }),
        conversations.addMessage({ deviceId: "another", chatJid: "ana@lid" }),
      ];
      for (const { id } of elsewhere) {
        for (const message of messages(id)) {
          await expect(send({ message })).rejects.toMatchObject({
            code: ErrorCodes.MESSAGE_NOT_FOUND,
          });
        }
      }
      expect(outbox.all()).toEqual([]);
    });
  });

  describe("delete for everyone", () => {
    const revoke = (targetMessageId: string) =>
      send({ message: { type: "revoke", targetMessageId } });

    it("queues the revoke of one of ours, in its chat", async () => {
      const { id } = conversations.addMessage({
        deviceId,
        chatJid: "ana@lid",
        fromMe: true,
        sentAt: new Date(),
      });
      await expect(revoke(id)).resolves.toMatchObject({ status: "PENDING" });
      expect(outbox.all()[0]).toMatchObject({
        toJid: "ana@lid",
        type: "revoke",
        content: { targetMessageId: id },
      });
    });

    it.each([
      ["the person's", { fromMe: false, sentAt: new Date() }],
      ["an old one", { fromMe: true, sentAt: new Date("2020-01-01") }],
      [
        "a deleted one",
        { fromMe: true, sentAt: new Date(), deletedAt: new Date() },
      ],
    ])("refuses %s", async (_, overrides) => {
      const { id } = conversations.addMessage({
        deviceId,
        chatJid: "ana@lid",
        ...overrides,
      });
      await expect(revoke(id)).rejects.toMatchObject({
        code: ErrorCodes.MESSAGE_NOT_DELETABLE,
      });
      expect(outbox.all()).toEqual([]);
    });

    it("is no first contact, even where only we wrote", async () => {
      conversations.addChat({ deviceId, jid: "novo@lid" });
      const { id } = conversations.addMessage({
        deviceId,
        chatJid: "novo@lid",
        fromMe: true,
        sentAt: new Date(),
      });
      devices.patch(deviceId, {
        outreachPausedUntil: new Date(Date.now() + 60_000),
      });
      await send({
        recipient: { chatJid: "novo@lid" },
        message: { type: "revoke", targetMessageId: id },
      });
      expect(outbox.all()[0]).toMatchObject({
        type: "revoke",
        isFirstContact: false,
      });
    });

    it("never reaches a message of another chat", async () => {
      const { id } = conversations.addMessage({
        deviceId,
        chatJid: "beto@lid",
        fromMe: true,
        sentAt: new Date(),
      });
      await expect(revoke(id)).rejects.toMatchObject({
        code: ErrorCodes.MESSAGE_NOT_FOUND,
      });
    });
  });

  describe("sending again one that failed", () => {
    const failOne = async (overrides: Partial<SendMessageInput> = {}) => {
      const { messageId } = await send(overrides);
      outbox.patch(messageId, { status: "FAILED" });
      return messageId;
    };
    const resend = (
      messageId: string,
      overrides: Partial<Parameters<typeof sut.resend>[0]> = {},
    ) =>
      sut.resend({
        accountId: "a",
        deviceId,
        messageId,
        idempotencyKey: "again-1",
        source: "dashboard",
        userId: "user-1",
        ...overrides,
      });

    it("queues a new message with what the old one carried, to the same chat", async () => {
      const failedId = await failOne({ message: text("de novo") });
      outbox.extras.set(failedId, {
        stored: { type: "text", content: { text: "de novo" } },
        replyToMessageId: "quoted-1",
        media: {
          key: "media/account-1/device-1/copy-1",
          mimeType: "image/png",
          sizeBytes: 3,
        },
      });
      const before = Date.now();

      const result = await resend(failedId);

      expect(result).toMatchObject({
        status: "PENDING",
        recipient: { jid: "ana@lid", phone: "5511999990000", name: "Ana" },
      });
      expect(result.messageId).not.toBe(failedId);
      const [old, again] = outbox.all();
      // The one that failed stays as it is.
      expect(old).toMatchObject({ id: failedId, status: "FAILED" });
      expect(again).toMatchObject({
        id: result.messageId,
        toJid: "ana@lid",
        type: "text",
        content: { text: "de novo" },
        idempotencyKey: "again-1",
        source: "dashboard",
        sentByUserId: "user-1",
        status: "PENDING",
        isFirstContact: false,
      });
      expect(again!.expiresAt.getTime()).toBeGreaterThanOrEqual(
        before + 3_600_000,
      );
      expect(outbox.extras.get(result.messageId)).toEqual({
        stored: { type: "text", content: { text: "de novo" } },
        replyToMessageId: "quoted-1",
        media: {
          key: "media/account-1/device-1/copy-1",
          mimeType: "image/png",
          sizeBytes: 3,
        },
      });
    });

    it.each(["PENDING", "SENDING", "SERVER_ACK", "UNCERTAIN"] as const)(
      "never one that is %s: only a failure is known not to have left",
      async (status) => {
        const { messageId } = await send();
        outbox.patch(messageId, { status });
        await expect(resend(messageId)).rejects.toMatchObject({
          statusCode: 409,
          code: ErrorCodes.MESSAGE_NOT_RESENDABLE,
        });
        expect(outbox.all()).toHaveLength(1);
      },
    );

    it("a message of another device, or account, does not exist", async () => {
      const failedId = await failOne();
      const other = devices.seed({ accountId: "a", status: "CONNECTED" });
      outbox.accountOf.set(other.id, "a");
      await expect(
        resend(failedId, { deviceId: other.id }),
      ).rejects.toMatchObject({ code: ErrorCodes.MESSAGE_NOT_FOUND });
      await expect(resend(failedId, { accountId: "b" })).rejects.toMatchObject({
        code: ErrorCodes.DEVICE_NOT_FOUND,
      });
      await expect(resend("nothing")).rejects.toMatchObject({
        code: ErrorCodes.MESSAGE_NOT_FOUND,
      });
      expect(outbox.all()).toHaveLength(1);
    });

    it("the same key sends it again only once, and is a conflict for another message", async () => {
      const failedId = await failOne();
      const otherId = await failOne();
      const first = await resend(failedId);
      await expect(resend(failedId)).resolves.toEqual(first);
      expect(outbox.all()).toHaveLength(3);
      await expect(resend(otherId)).rejects.toMatchObject({
        code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT,
      });
    });

    it("a token limited to other people may not send it again", async () => {
      const failedId = await failOne();
      await expect(
        resend(failedId, { source: "api", allowedRecipients: ["551188"] }),
      ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_ALLOWED });
      await expect(
        resend(failedId, {
          source: "api",
          allowedRecipients: ["5511999990000"],
        }),
      ).resolves.toBeDefined();
    });

    it("a first contact is still one: limited, and refused while WhatsApp restricts them", async () => {
      conversations.addChat({ deviceId, jid: "cold@lid", lastInboundAt: null });
      const failedId = await failOne({ recipient: { chatJid: "cold@lid" } });
      devices.patch(deviceId, {
        outreachPausedUntil: new Date(Date.now() + 60_000),
      });
      await expect(resend(failedId)).rejects.toMatchObject({
        statusCode: 429,
        code: ErrorCodes.OUTREACH_PAUSED,
      });
      devices.patch(deviceId, { outreachPausedUntil: null });
      const again = await resend(failedId);
      expect(
        outbox.all().find((row) => row.id === again.messageId),
      ).toMatchObject({ isFirstContact: true });
    });

    it("refuses a key that is empty or too long", async () => {
      const failedId = await failOne();
      for (const idempotencyKey of ["", "k".repeat(201)]) {
        await expect(
          resend(failedId, { idempotencyKey }),
        ).rejects.toMatchObject({ statusCode: 400 });
      }
    });
  });
});
