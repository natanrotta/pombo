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
});
