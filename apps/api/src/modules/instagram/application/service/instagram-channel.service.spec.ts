import { Readable } from "node:stream";
import type {
  ChannelMessage,
  ChannelSendInput,
} from "@modules/conversations/domain/provider/channel.interface";
import type {
  DownloadInstagramMediaUseCase,
  FetchInstagramAvatarUseCase,
  GetInstagramMessageUseCase,
  MarkInstagramChatReadUseCase,
  SendInstagramMessageUseCase,
  SendInstagramReadReceiptUseCase,
} from "@modules/instagram/application/use-case/messages";
import { CHAT, DEVICE } from "@modules/instagram/test/instagram.factory";
import { ErrorCodes } from "@shared/error/error-codes";
import { InstagramChannel } from "./instagram-channel.service";

const TARGET = "3f1c2f0e-0000-4000-8000-0000000000aa";
const UPLOAD = {
  id: "3f1c2f0e-0000-4000-8000-0000000000ab",
  key: "media/account-1/device-1/copy-1",
  link: "https://bucket.s3/u1",
  mimeType: "image/gif",
  sizeBytes: 10,
  fileName: "oi.gif",
};

function setup() {
  const send = vi.fn().mockResolvedValue({ messageId: "m1" });
  const resend = vi.fn().mockResolvedValue({ messageId: "m2" });
  const fetchPhoto = vi.fn();
  const getMessage = vi.fn();
  const readReceipt = vi.fn().mockResolvedValue(undefined);
  const sut = new InstagramChannel(
    { execute: send, resend } as unknown as SendInstagramMessageUseCase,
    {} as MarkInstagramChatReadUseCase,
    {} as DownloadInstagramMediaUseCase,
    { execute: getMessage } as unknown as GetInstagramMessageUseCase,
    { execute: fetchPhoto } as unknown as FetchInstagramAvatarUseCase,
    { execute: readReceipt } as unknown as SendInstagramReadReceiptUseCase,
  );
  return { sut, send, resend, fetchPhoto, getMessage, readReceipt };
}

const input = (message: ChannelMessage): ChannelSendInput => ({
  accountId: "account-1",
  deviceId: DEVICE,
  to: CHAT,
  message,
  idempotencyKey: "key-1",
  source: "api",
  allowedRecipients: [],
  allowMediaUrls: true,
});

describe("InstagramChannel", () => {
  it.each<[string, ChannelMessage, object]>([
    ["text", { type: "text", text: "oi" }, { type: "text", text: "oi" }],
    [
      "a video",
      { type: "video", media: { url: "https://e.com/a.mp4" } },
      { type: "video", media: { url: "https://e.com/a.mp4" } },
    ],
    [
      "an uploaded PDF, with the upload's name",
      {
        type: "document",
        media: {
          upload: { ...UPLOAD, mimeType: "application/pdf", fileName: "a.pdf" },
        },
      },
      {
        type: "document",
        media: { url: UPLOAD.link },
        fileName: "a.pdf",
      },
    ],
    ["the heart", { type: "heart" }, { type: "heart" }],
    [
      "quick replies",
      {
        type: "buttons",
        text: "Escolha",
        buttons: [{ id: "a", title: "A" }],
      },
      { type: "buttons", text: "Escolha", buttons: [{ id: "a", title: "A" }] },
    ],
    [
      "a link button",
      {
        type: "cta_url",
        text: "Pedido",
        buttonText: "Ver",
        url: "https://e.com/p",
      },
      {
        type: "cta_url",
        text: "Pedido",
        buttonText: "Ver",
        url: "https://e.com/p",
      },
    ],
    [
      "a ❤ reaction",
      { type: "reaction", emoji: "❤️", targetMessageId: TARGET },
      { type: "reaction", messageId: TARGET, emoji: "❤️" },
    ],
  ])("sends %s as the Instagram module names it", async (_, message, sent) => {
    const { sut, send } = setup();
    await sut.send(input(message));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: CHAT,
        message: sent,
        accountId: "account-1",
        deviceId: DEVICE,
      }),
    );
  });

  it("keeps who sent it from the dashboard", async () => {
    const { sut, send } = setup();
    await sut.send({ ...input({ type: "heart" }), userId: "u-1" });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u-1" }),
    );
  });

  it("a GIF goes from a GIF file, linked to its upload", async () => {
    const { sut, send } = setup();
    await sut.send(input({ type: "gif", media: { upload: UPLOAD } }));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        message: { type: "gif", media: { url: UPLOAD.link } },
        mediaUploadId: UPLOAD.id,
        // The copy of the upload that the message keeps.
        mediaFile: {
          key: UPLOAD.key,
          mimeType: UPLOAD.mimeType,
          sizeBytes: UPLOAD.sizeBytes,
        },
      }),
    );
    await expect(
      sut.send(
        input({
          type: "gif",
          media: { upload: { ...UPLOAD, mimeType: "video/mp4" } },
        }),
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.FILE_INVALID_TYPE });
  });

  it.each<[string, ChannelMessage]>([
    [
      "a caption with a file",
      { type: "image", media: { url: "https://e.com/a.png" }, caption: "x" },
    ],
    [
      "a header on quick replies",
      {
        type: "buttons",
        text: "Escolha",
        header: "Topo",
        buttons: [{ id: "a", title: "A" }],
      },
    ],
    [
      "a footer on a link button",
      {
        type: "cta_url",
        text: "Pedido",
        footer: "Rodapé",
        buttonText: "Ver",
        url: "https://e.com/p",
      },
    ],
    [
      "a location",
      { type: "location", location: { latitude: 1, longitude: 2 } },
    ],
  ])("refuses %s, which Instagram would lose", async (_, message) => {
    const { sut, send } = setup();
    await expect(sut.send(input(message))).rejects.toMatchObject({
      code: ErrorCodes.CHANNEL_NOT_SUPPORTED,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("Meta's limits are a validation error, never a crash", async () => {
    const { sut, send } = setup();
    await expect(
      sut.send(
        input({
          type: "buttons",
          text: "Escolha",
          buttons: [{ id: "a", title: "x".repeat(21) }],
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 422 });
    await expect(
      sut.send(
        input({
          type: "cta_url",
          text: "x".repeat(641),
          buttonText: "Ver",
          url: "https://e.com/p",
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 422 });
    expect(send).not.toHaveBeenCalled();
  });

  it("only answers a chat, never a phone", async () => {
    const { sut } = setup();
    await expect(
      sut.send({ ...input({ type: "text", text: "oi" }), to: "5511999990000" }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("a sent reaction has no message of its own in the chat", async () => {
    const { sut, getMessage } = setup();
    const sent = {
      messageId: "m1",
      chatId: CHAT,
      status: "SERVER_ACK",
      error: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    getMessage.mockResolvedValue({ ...sent, isReaction: true });
    expect(await sut.findSent("account-1", DEVICE, "m1")).toMatchObject({
      messageId: "m1",
      storedMessageId: null,
    });
    getMessage.mockResolvedValue({ ...sent, isReaction: false });
    expect(await sut.findSent("account-1", DEVICE, "m1")).toMatchObject({
      storedMessageId: "m1",
    });
  });

  it("fetches the photo of who wrote, by the chat's igsid", async () => {
    const { sut, fetchPhoto } = setup();
    const photo = { body: Readable.from(["x"]), mimeType: "image/jpeg" };
    fetchPhoto.mockResolvedValue(photo);
    const target = {
      accountId: "account-1",
      deviceId: DEVICE,
      chatId: CHAT,
      isGroup: false,
      jid: null,
      phone: null,
      igsid: "998877",
      username: "ana",
    };
    expect(await sut.fetchAvatar(target)).toEqual({
      ...photo,
      fileName: null,
    });
    expect(fetchPhoto).toHaveBeenCalledWith(DEVICE, "998877");
    fetchPhoto.mockResolvedValue(null);
    expect(await sut.fetchAvatar(target)).toBeNull();
  });

  it("sends a read receipt through its use case", async () => {
    const { sut, readReceipt } = setup();
    const target = {
      accountId: "account-1",
      deviceId: DEVICE,
      chatId: CHAT,
      jid: null,
      igsid: "998877",
      windowClosesAt: null,
      messages: [{ waMessageId: "mid.1", senderJid: null }],
    };
    await sut.sendReadReceipt(target);
    expect(readReceipt).toHaveBeenCalledWith(target);
  });

  it("sends a failed message again through the same use case", async () => {
    const { sut, resend, send } = setup();
    const request = {
      accountId: "account-1",
      deviceId: DEVICE,
      messageId: "failed-1",
      idempotencyKey: "again-1",
      source: "api" as const,
      allowedRecipients: [CHAT],
    };
    await expect(sut.resend(request)).resolves.toEqual({ messageId: "m2" });
    expect(resend).toHaveBeenCalledExactlyOnceWith(request);
    expect(send).not.toHaveBeenCalled();
  });
});
