import { createHash } from "node:crypto";
import {
  mockAppConfig,
  mockLoggerProvider,
  mockStorageProvider,
} from "@test/mocks";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { fakeChannel } from "@modules/conversations/test/fake-channel";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { mockMessageMediaRepository } from "@modules/conversations/test/mock-message-media.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  type SendChannelMessageInput,
  SendChannelMessageUseCase,
} from "./send-channel-message.use-case";

const NOW = new Date("2026-12-02T12:00:00.000Z");
const UPLOAD = "11111111-2222-4333-8444-555555555555";
const UPLOAD_KEY = `uploads/account-1/${UPLOAD}`;
/** The message's own copy: named by the request's key and the upload. */
const copyKey = (deviceId: string, idempotencyKey = "12345678"): string =>
  `media/account-1/${deviceId}/${createHash("sha256")
    .update(`${idempotencyKey}\n${UPLOAD}`)
    .digest("hex")
    .slice(0, 32)}`;
const uploaded = (modifiedAt = new Date("2026-12-02T09:00:00.000Z")) => ({
  mimeType: "image/jpeg",
  sizeBytes: 1024,
  modifiedAt,
});

describe("SendChannelMessageUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let conversations: InMemoryConversationsRepository;
  let media: ReturnType<typeof mockMessageMediaRepository>;
  let storage: ReturnType<typeof mockStorageProvider>;
  let whatsapp: ReturnType<typeof fakeChannel>;
  let instagram: ReturnType<typeof fakeChannel>;
  let useCase: SendChannelMessageUseCase;

  const input = (
    overrides: Partial<SendChannelMessageInput> = {},
  ): SendChannelMessageInput => ({
    accountId: "account-1",
    deviceId: "qr-1",
    to: { phone: "+55 11 99999-0000" },
    message: { type: "text", text: "oi" },
    idempotencyKey: "12345678",
    source: "api",
    allowedRecipients: [],
    recipientRule: "anyone",
    allowMediaUrls: false,
    ...overrides,
  });

  beforeEach(() => {
    devices = new InMemoryDevicesRepository();
    devices.seed({ id: "qr-1", accountId: "account-1" });
    devices.seedInstagram({ id: "ig-1", accountId: "account-1" });
    conversations = new InMemoryConversationsRepository();
    conversations.addChat({ deviceId: "qr-1", jid: "ana@lid" });
    media = mockMessageMediaRepository();
    storage = mockStorageProvider();
    storage.getSignedUrl.mockResolvedValue("https://s3.example/signed");
    whatsapp = fakeChannel("WHATSAPP");
    instagram = fakeChannel("INSTAGRAM");
    useCase = new SendChannelMessageUseCase(
      devices,
      conversations,
      media,
      storage,
      new ChannelRegistry([whatsapp, instagram]),
      mockAppConfig({ OUTBOX_TTL_HOURS: 24 }),
      mockLoggerProvider(),
    );
  });

  it("sends through the device's channel, to the phone's digits", async () => {
    await expect(useCase.execute(input(), NOW)).resolves.toEqual({
      messageId: "sent-1",
      status: "PENDING",
    });
    expect(whatsapp.send).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: "account-1",
        deviceId: "qr-1",
        to: "5511999990000",
        message: { type: "text", text: "oi" },
        idempotencyKey: "12345678",
      }),
    );
  });

  it("names who sent it from the dashboard; a token has nobody", async () => {
    await useCase.execute(input({ source: "dashboard", userId: "u-1" }), NOW);
    await useCase.execute(input(), NOW);
    const [dashboard, api] = whatsapp.send.mock.calls.map(([call]) => call);
    expect(dashboard).toMatchObject({ source: "dashboard", userId: "u-1" });
    expect(api).not.toHaveProperty("userId");
  });

  it("names a chat by its jid on a WhatsApp device", async () => {
    await useCase.execute(input({ to: { chatId: chatIdOf("ana@lid") } }), NOW);
    expect(whatsapp.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: "ana@lid" }),
    );
  });

  it("refuses a device of another account", async () => {
    await expect(
      useCase.execute(input({ accountId: "account-2" }), NOW),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect(whatsapp.send).not.toHaveBeenCalled();
  });

  it("passes a file's URL as it came", async () => {
    const message = {
      type: "image" as const,
      media: { url: "https://e.com/a.jpg" },
    };
    await useCase.execute(input({ message, allowMediaUrls: true }), NOW);
    expect(whatsapp.send).toHaveBeenCalledWith(
      expect.objectContaining({ message, allowMediaUrls: true }),
    );
    expect(storage.stat).not.toHaveBeenCalled();
    expect(storage.copy).not.toHaveBeenCalled();
  });

  it("gives the message its own copy of an upload, with a signed link that outlives the queue", async () => {
    storage.stat.mockResolvedValue(uploaded());
    await useCase.execute(
      input({
        deviceId: "ig-1",
        to: { chatId: "chat-9" },
        message: { type: "image", media: { id: UPLOAD }, caption: "c" },
      }),
      NOW,
    );
    // Only ever under the folder of the account that asks.
    expect(storage.stat).toHaveBeenCalledExactlyOnceWith(UPLOAD_KEY);
    expect(storage.copy).toHaveBeenCalledExactlyOnceWith(
      UPLOAD_KEY,
      copyKey("ig-1"),
    );
    expect(storage.getSignedUrl).toHaveBeenCalledWith(
      copyKey("ig-1"),
      25 * 60 * 60,
      { contentType: "image/jpeg" },
    );
    expect(instagram.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "chat-9",
        message: {
          type: "image",
          caption: "c",
          media: {
            upload: {
              id: UPLOAD,
              key: copyKey("ig-1"),
              link: "https://s3.example/signed",
              mimeType: "image/jpeg",
              sizeBytes: 1024,
              fileName: null,
            },
          },
        },
      }),
    );
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it("the same request copies to the same place, and another one to its own", async () => {
    storage.stat.mockResolvedValue(uploaded());
    const send = (idempotencyKey: string) =>
      useCase.execute(
        input({
          idempotencyKey,
          message: { type: "image", media: { id: UPLOAD } },
        }),
        NOW,
      );
    await send("12345678");
    await send("12345678");
    await send("87654321");
    expect(storage.copy.mock.calls.map(([, to]) => to as string)).toEqual([
      copyKey("qr-1"),
      copyKey("qr-1"),
      copyKey("qr-1", "87654321"),
    ]);
  });

  it("turns a template's header upload into a link too", async () => {
    const official = fakeChannel("WHATSAPP_OFFICIAL");
    devices.seedOfficial({ id: "off-1", accountId: "account-1" });
    useCase = new SendChannelMessageUseCase(
      devices,
      conversations,
      media,
      storage,
      new ChannelRegistry([official]),
      mockAppConfig({ OUTBOX_TTL_HOURS: 24 }),
      mockLoggerProvider(),
    );
    storage.stat.mockResolvedValue(uploaded(NOW));
    await useCase.execute(
      input({
        deviceId: "off-1",
        to: { phone: "5511999990000" },
        message: {
          type: "template",
          templateId: "t-1",
          variables: { "body.1": "Ana" },
          headerMedia: { id: UPLOAD },
        },
      }),
      NOW,
    );
    expect(official.send).toHaveBeenCalledWith(
      expect.objectContaining({
        message: {
          type: "template",
          templateId: "t-1",
          variables: { "body.1": "Ana" },
          headerMedia: {
            upload: expect.objectContaining({
              key: copyKey("off-1"),
              link: "https://s3.example/signed",
            }),
          },
        },
      }),
    );
  });

  it("signs for seven days at most", async () => {
    useCase = new SendChannelMessageUseCase(
      devices,
      conversations,
      media,
      storage,
      new ChannelRegistry([whatsapp]),
      mockAppConfig({ OUTBOX_TTL_HOURS: 24 * 30 }),
      mockLoggerProvider(),
    );
    storage.stat.mockResolvedValue(uploaded(NOW));
    await useCase.execute(
      input({ message: { type: "image", media: { id: UPLOAD } } }),
      NOW,
    );
    expect(storage.getSignedUrl).toHaveBeenCalledWith(
      expect.any(String),
      7 * 24 * 60 * 60,
      expect.anything(),
    );
  });

  it.each([
    ["unknown", null],
    ["too old", uploaded(new Date("2026-12-01T11:59:00.000Z"))],
  ])("refuses an upload that is %s", async (_, upload) => {
    storage.stat.mockResolvedValue(upload);
    await expect(
      useCase.execute(
        input({ message: { type: "document", media: { id: UPLOAD } } }),
        NOW,
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_NOT_FOUND });
    expect(storage.copy).not.toHaveBeenCalled();
    expect(storage.getSignedUrl).not.toHaveBeenCalled();
    expect(whatsapp.send).not.toHaveBeenCalled();
  });

  it.each(["u", "../account-2/x", `${UPLOAD}/../x`, `account-2/${UPLOAD}`])(
    "an id that is not an upload's never reaches the storage: %s",
    async (id) => {
      await expect(
        useCase.execute(
          input({ message: { type: "image", media: { id } } }),
          NOW,
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_NOT_FOUND });
      expect(storage.stat).not.toHaveBeenCalled();
      expect(storage.copy).not.toHaveBeenCalled();
    },
  );

  describe("a send that the channel refuses", () => {
    const refused = new Error("refused");
    const send = () =>
      useCase.execute(
        input({ message: { type: "image", media: { id: UPLOAD } } }),
        NOW,
      );

    beforeEach(() => {
      storage.stat.mockResolvedValue(uploaded());
      whatsapp.send.mockRejectedValue(refused);
    });

    it("deletes the copy that no message kept", async () => {
      await expect(send()).rejects.toBe(refused);
      expect(media.isKeyUsed).toHaveBeenCalledExactlyOnceWith(
        "account-1",
        copyKey("qr-1"),
      );
      expect(storage.delete).toHaveBeenCalledExactlyOnceWith(copyKey("qr-1"));
    });

    it("keeps the copy of a message that was saved before it failed", async () => {
      media.isKeyUsed.mockResolvedValue(true);
      await expect(send()).rejects.toBe(refused);
      expect(storage.delete).not.toHaveBeenCalled();
    });

    it("says the channel's error even when the copy cannot be deleted", async () => {
      storage.delete.mockRejectedValue(new Error("s3 down"));
      await expect(send()).rejects.toBe(refused);
    });

    it("has nothing to delete without an upload", async () => {
      await expect(useCase.execute(input(), NOW)).rejects.toBe(refused);
      expect(media.isKeyUsed).not.toHaveBeenCalled();
      expect(storage.delete).not.toHaveBeenCalled();
    });
  });

  describe("a token that sends only to who already wrote", () => {
    const known = (to: SendChannelMessageInput["to"], deviceId = "qr-1") =>
      useCase.execute(input({ to, deviceId, recipientRule: "known" }), NOW);

    beforeEach(() => {
      conversations.addChat({
        deviceId: "qr-1",
        jid: "bia@lid",
        phone: "5511888880000",
      });
      // The number wrote first, and the person never answered.
      conversations.addChat({
        deviceId: "qr-1",
        jid: "caio@lid",
        phone: "5511777770000",
        lastInboundAt: null,
      });
      conversations.addChat({
        deviceId: "qr-1",
        jid: "1-2@g.us",
        lastInboundAt: null,
      });
      conversations.addChat({
        deviceId: "ig-1",
        jid: null,
        id: "ig-chat",
        type: "INSTAGRAM",
      });
    });

    it.each<[string, SendChannelMessageInput["to"]]>([
      ["a phone", { phone: "+55 11 88888-0000" }],
      ["a chat id", { chatId: chatIdOf("bia@lid") }],
      ["a jid", { chatJid: "bia@lid" }],
      ["a tool's key", { key: "bia@lid" }],
      ["a phone's jid", { key: "5511888880000@s.whatsapp.net" }],
      ["a group the number is in", { chatJid: "1-2@g.us" }],
    ])("sends to who wrote, named by %s", async (_, to) => {
      await known(to);
      expect(whatsapp.send).toHaveBeenCalledTimes(1);
    });

    it("sends to who wrote on a channel that names chats by id", async () => {
      await known({ chatId: "ig-chat" }, "ig-1");
      expect(instagram.send).toHaveBeenCalledTimes(1);
    });

    it.each<[string, SendChannelMessageInput["to"]]>([
      ["a phone with no chat", { phone: "5511999990000" }],
      ["a jid with no chat", { chatJid: "nobody@lid" }],
      ["someone who never answered", { phone: "5511777770000" }],
      ["someone who never answered, by jid", { key: "caio@lid" }],
    ])("refuses %s, and queues nothing", async (_, to) => {
      await expect(known(to)).rejects.toMatchObject({
        statusCode: 403,
        code: ErrorCodes.RECIPIENT_NOT_KNOWN,
      });
      expect(whatsapp.send).not.toHaveBeenCalled();
    });

    it("sends by a phone's jid when the person wrote from their LID chat", async () => {
      // The phone's own chat exists, but the person only wrote from the LID one.
      conversations.addChat({
        deviceId: "qr-1",
        jid: "5511666660000@s.whatsapp.net",
        phone: null,
        lastInboundAt: null,
      });
      conversations.addChat({
        deviceId: "qr-1",
        jid: "duda@lid",
        phone: "5511666660000",
      });
      await known({ key: "5511666660000@s.whatsapp.net" });
      expect(whatsapp.send).toHaveBeenCalledTimes(1);
    });

    it("refuses a DM to an Instagram commenter who never sent a DM", async () => {
      // Comments and mentions never set the chat's last inbound time.
      conversations.addChat({
        deviceId: "ig-1",
        jid: null,
        id: "ig-commenter",
        type: "INSTAGRAM",
        lastInboundAt: null,
      });
      await expect(
        known({ chatId: "ig-commenter" }, "ig-1"),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: ErrorCodes.RECIPIENT_NOT_KNOWN,
      });
      expect(instagram.send).not.toHaveBeenCalled();
    });

    it("does not count a chat of another device", async () => {
      devices.seed({ id: "qr-2", accountId: "account-1" });
      await expect(
        known({ phone: "5511888880000" }, "qr-2"),
      ).rejects.toMatchObject({ code: ErrorCodes.RECIPIENT_NOT_KNOWN });
    });
  });
});
