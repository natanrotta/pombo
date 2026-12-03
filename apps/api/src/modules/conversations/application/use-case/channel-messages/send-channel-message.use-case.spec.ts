import { mockAppConfig, mockStorageProvider } from "@test/mocks";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { chatIdOf } from "@modules/conversations/test/chat.factory";
import { fakeChannel } from "@modules/conversations/test/fake-channel";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import {
  makeMediaUpload,
  mockMediaUploadsRepository,
} from "@modules/conversations/test/mock-media-uploads.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  type SendChannelMessageInput,
  SendChannelMessageUseCase,
} from "./send-channel-message.use-case";

const NOW = new Date("2026-12-02T12:00:00.000Z");

describe("SendChannelMessageUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let conversations: InMemoryConversationsRepository;
  let uploads: ReturnType<typeof mockMediaUploadsRepository>;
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
    uploads = mockMediaUploadsRepository();
    storage = mockStorageProvider();
    storage.getSignedUrl.mockResolvedValue("https://s3.example/signed");
    whatsapp = fakeChannel("WHATSAPP");
    instagram = fakeChannel("INSTAGRAM");
    useCase = new SendChannelMessageUseCase(
      devices,
      conversations,
      uploads,
      storage,
      new ChannelRegistry([whatsapp, instagram]),
      mockAppConfig({ OUTBOX_TTL_HOURS: 24 }),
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
    expect(uploads.find).not.toHaveBeenCalled();
  });

  it("turns an upload into a signed link that outlives the queue", async () => {
    const upload = makeMediaUpload({
      accountId: "account-1",
      createdAt: new Date("2026-12-02T09:00:00.000Z"),
    });
    uploads.find.mockResolvedValue(upload);
    await useCase.execute(
      input({
        deviceId: "ig-1",
        to: { chatId: "chat-9" },
        message: { type: "image", media: { id: upload.id }, caption: "c" },
      }),
      NOW,
    );
    expect(uploads.find).toHaveBeenCalledWith("account-1", upload.id);
    expect(storage.getSignedUrl).toHaveBeenCalledWith(
      upload.storageKey,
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
              id: upload.id,
              link: "https://s3.example/signed",
              mimeType: "image/jpeg",
              sizeBytes: 1024,
              fileName: "photo.jpg",
            },
          },
        },
      }),
    );
  });

  it("turns a template's header upload into a link too", async () => {
    const official = fakeChannel("WHATSAPP_OFFICIAL");
    devices.seedOfficial({ id: "off-1", accountId: "account-1" });
    useCase = new SendChannelMessageUseCase(
      devices,
      conversations,
      uploads,
      storage,
      new ChannelRegistry([official]),
      mockAppConfig({ OUTBOX_TTL_HOURS: 24 }),
    );
    uploads.find.mockResolvedValue(makeMediaUpload({ createdAt: NOW }));
    await useCase.execute(
      input({
        deviceId: "off-1",
        to: { phone: "5511999990000" },
        message: {
          type: "template",
          templateId: "t-1",
          variables: { "body.1": "Ana" },
          headerMedia: { id: "u" },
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
      uploads,
      storage,
      new ChannelRegistry([whatsapp]),
      mockAppConfig({ OUTBOX_TTL_HOURS: 24 * 30 }),
    );
    uploads.find.mockResolvedValue(makeMediaUpload({ createdAt: NOW }));
    await useCase.execute(
      input({ message: { type: "image", media: { id: "u" } } }),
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
    [
      "too old",
      makeMediaUpload({ createdAt: new Date("2026-12-01T11:59:00.000Z") }),
    ],
  ])("refuses an upload that is %s", async (_, upload) => {
    uploads.find.mockResolvedValue(upload);
    await expect(
      useCase.execute(
        input({ message: { type: "document", media: { id: "u" } } }),
        NOW,
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_NOT_FOUND });
    expect(storage.getSignedUrl).not.toHaveBeenCalled();
    expect(whatsapp.send).not.toHaveBeenCalled();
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
