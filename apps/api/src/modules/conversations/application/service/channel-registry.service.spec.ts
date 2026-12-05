import { Readable } from "node:stream";
import type { DeviceType } from "@pingo/shared-types";
import type {
  ChannelSendInput,
  IChannel,
} from "@modules/conversations/domain/provider/channel.interface";
import { ErrorCodes } from "@shared/error/error-codes";
import { ChannelRegistry } from "./channel-registry.service";

const channel = (
  type: DeviceType,
): IChannel & { send: ReturnType<typeof vi.fn> } => ({
  type,
  send: vi.fn().mockResolvedValue({ messageId: "m", status: "PENDING" }),
  resend: vi.fn().mockResolvedValue({ messageId: "again", status: "PENDING" }),
  markRead: vi.fn().mockResolvedValue({ read: 1 }),
  findSent: vi.fn(),
  downloadMedia: vi.fn().mockResolvedValue({
    body: Readable.from([]),
    mimeType: "image/png",
    fileName: null,
  }),
});

const input = (message: ChannelSendInput["message"]): ChannelSendInput => ({
  accountId: "a",
  deviceId: "d",
  to: "9@lid",
  message,
  source: "api",
  idempotencyKey: "12345678",
  allowedRecipients: [],
  allowMediaUrls: false,
});

describe("ChannelRegistry", () => {
  const whatsapp = channel("WHATSAPP");
  const official = channel("WHATSAPP_OFFICIAL");
  const registry = new ChannelRegistry([whatsapp, official]);

  beforeEach(() => vi.clearAllMocks());

  it("knows which channels fetch photos", () => {
    const instagram = {
      ...channel("INSTAGRAM"),
      fetchAvatar: vi.fn().mockResolvedValue(null),
    };
    expect(new ChannelRegistry([whatsapp, instagram]).withAvatars()).toEqual([
      "INSTAGRAM",
    ]);
    expect(registry.withAvatars()).toEqual([]);
  });

  it("picks the channel of the device's type", () => {
    expect(registry.for("WHATSAPP")).toBe(whatsapp);
    expect(registry.for("WHATSAPP_OFFICIAL")).toBe(official);
  });

  it("sends a failed message again through the device's channel", async () => {
    const request = {
      accountId: "a",
      deviceId: "d",
      messageId: "failed-1",
      idempotencyKey: "12345678",
      source: "dashboard" as const,
      allowedRecipients: [],
    };
    await expect(
      registry.resend("WHATSAPP_OFFICIAL", request),
    ).resolves.toEqual({ messageId: "again", status: "PENDING" });
    expect(official.resend).toHaveBeenCalledExactlyOnceWith(request);
    expect(whatsapp.resend).not.toHaveBeenCalled();
    expect(() => registry.resend("INSTAGRAM", request)).toThrow(
      expect.objectContaining({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED }),
    );
  });

  it("refuses a type no module registered", () => {
    expect(() => registry.for("INSTAGRAM")).toThrow(
      expect.objectContaining({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED }),
    );
  });

  it("sends what the channel can send", async () => {
    const text = input({ type: "text", text: "oi" });
    await registry.send("WHATSAPP_OFFICIAL", text);
    expect(official.send).toHaveBeenCalledWith(text);
  });

  const buttons: ChannelSendInput["message"] = {
    type: "buttons",
    text: "Confirma?",
    buttons: [{ id: "yes", title: "Sim" }],
  };

  it.each<[ChannelSendInput["message"]]>([
    [{ type: "reaction", emoji: "👍", targetMessageId: "x" }],
    [{ type: "video", media: { url: "https://e.com/a.mp4" } }],
    [buttons],
    [
      {
        type: "list",
        text: "Qual?",
        buttonText: "Ver",
        sections: [{ title: "A", rows: [{ id: "1", title: "Um" }] }],
      },
    ],
    [
      {
        type: "cta_url",
        text: "Pedido",
        buttonText: "Ver",
        url: "https://e.com/p",
      },
    ],
  ])("an official number sends a %j", async (message) => {
    await registry.send("WHATSAPP_OFFICIAL", input(message));
    expect(official.send).toHaveBeenCalledOnce();
  });

  it.each<[DeviceType, ChannelSendInput["message"]]>([
    // D3: a QR code number never sends buttons.
    ["WHATSAPP", buttons],
    [
      "WHATSAPP",
      {
        type: "cta_url",
        text: "Pedido",
        buttonText: "Ver",
        url: "https://e.com/p",
      },
    ],
    ["WHATSAPP", { type: "template", templateId: "t", variables: {} }],
    ["INSTAGRAM", { type: "sticker", media: { url: "https://e.com/a.webp" } }],
    ["INSTAGRAM", { type: "template", templateId: "t", variables: {} }],
  ])(
    "refuses in %s a %j, without calling the channel",
    async (type, message) => {
      await expect(registry.send(type, input(message))).rejects.toMatchObject({
        code: ErrorCodes.CHANNEL_NOT_SUPPORTED,
      });
      expect(whatsapp.send).not.toHaveBeenCalled();
      expect(official.send).not.toHaveBeenCalled();
    },
  );

  describe("an upload", () => {
    const upload = (mimeType: string, sizeBytes: number) =>
      input({
        type: "image",
        media: {
          upload: {
            id: "u1",
            key: "media/account-1/device-1/copy-1",
            link: "https://bucket.s3/u1",
            mimeType,
            sizeBytes,
            fileName: null,
          },
        },
      });

    it("goes to the channel when it fits", async () => {
      const sent = upload("image/png", 1024);
      await registry.send("WHATSAPP_OFFICIAL", sent);
      expect(official.send).toHaveBeenCalledWith(sent);
    });

    it("is refused when the channel does not take its type", async () => {
      await expect(
        registry.send("WHATSAPP_OFFICIAL", upload("application/pdf", 10)),
      ).rejects.toMatchObject({ code: ErrorCodes.FILE_INVALID_TYPE });
      expect(official.send).not.toHaveBeenCalled();
    });

    it("is refused when it is larger than the channel sends", async () => {
      // An official image goes up to 5 MB; a QR code one up to 32 MB.
      await expect(
        registry.send(
          "WHATSAPP_OFFICIAL",
          upload("image/png", 6 * 1024 * 1024),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_TOO_LARGE });
      await registry.send("WHATSAPP", upload("image/png", 6 * 1024 * 1024));
      expect(whatsapp.send).toHaveBeenCalled();
    });

    it("in a template's header is checked by the kind of its file", async () => {
      const header = (mimeType: string, sizeBytes: number) =>
        input({
          type: "template",
          templateId: "t",
          variables: {},
          headerMedia: {
            upload: {
              id: "u1",
              key: "media/account-1/device-1/copy-1",
              link: "https://bucket.s3/u1",
              mimeType,
              sizeBytes,
              fileName: null,
            },
          },
        });
      await expect(
        registry.send(
          "WHATSAPP_OFFICIAL",
          header("image/png", 6 * 1024 * 1024),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_TOO_LARGE });
      await expect(
        registry.send("WHATSAPP_OFFICIAL", header("text/plain", 10)),
      ).resolves.toBeDefined();
      expect(official.send).toHaveBeenCalledOnce();
    });
  });

  describe("a file of a sticker or a GIF", () => {
    const file = (
      type: "sticker" | "gif",
      mimeType: string,
      sizeBytes: number,
    ) =>
      input({
        type,
        media: {
          upload: {
            id: "u1",
            key: "media/account-1/device-1/copy-1",
            link: "https://bucket.s3/u1",
            mimeType,
            sizeBytes,
            fileName: null,
          },
        },
      });

    it("a GIF is checked as a video, a sticker as a WebP", async () => {
      await registry.send("WHATSAPP", file("gif", "video/mp4", 1024));
      await registry.send("WHATSAPP", file("sticker", "image/webp", 1024));
      expect(whatsapp.send).toHaveBeenCalledTimes(2);
      await expect(
        registry.send("WHATSAPP", file("sticker", "image/png", 1024)),
      ).rejects.toMatchObject({ code: ErrorCodes.FILE_INVALID_TYPE });
      await expect(
        registry.send("WHATSAPP", file("sticker", "image/webp", 600 * 1024)),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_TOO_LARGE });
    });

    it("Instagram checks a GIF as the image it sends it as, and a document as a PDF", async () => {
      const instagram = channel("INSTAGRAM");
      const withInstagram = new ChannelRegistry([instagram]);
      await withInstagram.send("INSTAGRAM", file("gif", "image/gif", 1024));
      expect(instagram.send).toHaveBeenCalledOnce();
      await expect(
        withInstagram.send("INSTAGRAM", file("gif", "video/mp4", 1024)),
      ).rejects.toMatchObject({ code: ErrorCodes.FILE_INVALID_TYPE });
      await expect(
        withInstagram.send(
          "INSTAGRAM",
          file("gif", "image/gif", 9 * 1024 * 1024),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_TOO_LARGE });
      const document = (mimeType: string) =>
        input({
          type: "document",
          media: {
            upload: {
              id: "u1",
              key: "media/account-1/device-1/copy-1",
              link: "https://bucket.s3/u1",
              mimeType,
              sizeBytes: 1024,
              fileName: "a",
            },
          },
        });
      await withInstagram.send("INSTAGRAM", document("application/pdf"));
      await expect(
        withInstagram.send(
          "INSTAGRAM",
          document(
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          ),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.FILE_INVALID_TYPE });
      expect(instagram.send).toHaveBeenCalledTimes(2);
    });

    it("an official number takes them by Meta's limits", async () => {
      await registry.send("WHATSAPP_OFFICIAL", file("gif", "video/mp4", 1024));
      await registry.send(
        "WHATSAPP_OFFICIAL",
        file("sticker", "image/webp", 500 * 1024),
      );
      expect(official.send).toHaveBeenCalledTimes(2);
      await expect(
        registry.send(
          "WHATSAPP_OFFICIAL",
          file("gif", "video/mp4", 16 * 1024 * 1024 + 1),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_TOO_LARGE });
      await expect(
        registry.send("WHATSAPP_OFFICIAL", file("gif", "image/gif", 1024)),
      ).rejects.toMatchObject({ code: ErrorCodes.FILE_INVALID_TYPE });
      await expect(
        registry.send(
          "WHATSAPP_OFFICIAL",
          file("sticker", "image/webp", 500 * 1024 + 1),
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.MEDIA_TOO_LARGE });
    });

    it("is refused where the channel sends none", async () => {
      await expect(
        registry.send("INSTAGRAM", file("sticker", "image/webp", 10)),
      ).rejects.toMatchObject({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED });
    });
  });

  describe("a delete for everyone", () => {
    const request = {
      accountId: "a",
      deviceId: "d",
      to: "9@lid",
      messageId: "m",
      idempotencyKey: "delete-for-everyone:m",
      source: "api" as const,
      allowedRecipients: [],
    };

    it("goes to a channel that has it", async () => {
      const deleteForEveryone = vi
        .fn()
        .mockResolvedValue({ messageId: "s", status: "PENDING" });
      const qr = { ...channel("WHATSAPP"), deleteForEveryone };
      await new ChannelRegistry([qr]).deleteForEveryone("WHATSAPP", request);
      expect(deleteForEveryone).toHaveBeenCalledWith(request);
    });

    it("is refused by a type that cannot, or a channel without it", async () => {
      await expect(
        registry.deleteForEveryone("WHATSAPP_OFFICIAL", request),
      ).rejects.toMatchObject({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED });
      await expect(
        registry.deleteForEveryone("WHATSAPP", request),
      ).rejects.toMatchObject({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED });
    });
  });

  describe("a chat started by number", () => {
    const request = { accountId: "a", deviceId: "d", phone: "5511988887777" };

    it("goes to a channel that has it", async () => {
      const startChat = vi.fn().mockResolvedValue({ chatId: "c1" });
      const qr = { ...channel("WHATSAPP"), startChat };
      await expect(
        new ChannelRegistry([qr]).startChat("WHATSAPP", request),
      ).resolves.toEqual({ chatId: "c1" });
      expect(startChat).toHaveBeenCalledWith(request);
    });

    it("is refused where a number starts nothing (Instagram)", async () => {
      await expect(
        new ChannelRegistry([channel("INSTAGRAM")]).startChat(
          "INSTAGRAM",
          request,
        ),
      ).rejects.toMatchObject({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED });
    });
  });

  it("describes what each type can do", () => {
    expect(registry.capabilities("WHATSAPP")).toMatchObject({
      chatKey: "jid",
      groups: true,
      serviceWindowHours: null,
    });
    expect(registry.capabilities("INSTAGRAM")).toMatchObject({
      chatKey: "id",
      comments: true,
      serviceWindowHours: 24,
    });
  });
});
