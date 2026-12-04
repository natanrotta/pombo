import type {
  ChannelMessage,
  ChannelSendInput,
} from "@modules/conversations/domain/provider/channel.interface";
import type {
  DownloadOfficialMediaUseCase,
  GetOfficialMessageUseCase,
  MarkOfficialChatReadUseCase,
  SendOfficialMessageUseCase,
  SendOfficialReadReceiptUseCase,
  StartOfficialChatUseCase,
} from "@modules/whatsapp-official/application/use-case/messages";
import { ErrorCodes } from "@shared/error/error-codes";
import { OfficialChannel } from "./official-channel.service";

const TARGET = "3f1c2f0e-0000-4000-8000-000000000009";

describe("OfficialChannel", () => {
  const execute = vi.fn();
  const resend = vi
    .fn()
    .mockResolvedValue({ messageId: "m2", status: "SERVER_ACK" });
  const readReceipt = vi.fn().mockResolvedValue(undefined);
  const startChat = vi.fn().mockResolvedValue({ chatId: "c1" });
  const sut = new OfficialChannel(
    { execute, resend } as unknown as SendOfficialMessageUseCase,
    {} as MarkOfficialChatReadUseCase,
    {} as DownloadOfficialMediaUseCase,
    {} as GetOfficialMessageUseCase,
    { execute: readReceipt } as unknown as SendOfficialReadReceiptUseCase,
    { execute: startChat } as unknown as StartOfficialChatUseCase,
  );

  it("starts a chat by number through its use case", async () => {
    const request = { accountId: "a", deviceId: "d", phone: "5511988887777" };
    await expect(sut.startChat(request)).resolves.toEqual({ chatId: "c1" });
    expect(startChat).toHaveBeenCalledWith(request);
  });

  it("sends a read receipt through its use case", async () => {
    const target = {
      accountId: "a",
      deviceId: "d",
      chatId: "c",
      jid: null,
      igsid: null,
      windowClosesAt: null,
      messages: [{ waMessageId: "wamid.1", senderJid: null }],
    };
    await sut.sendReadReceipt(target);
    expect(readReceipt).toHaveBeenCalledWith(target);
  });
  const send = (message: ChannelMessage) =>
    sut.send({
      accountId: "a",
      deviceId: "d",
      to: "5511999990000",
      message,
      idempotencyKey: "k",
      source: "api",
      allowedRecipients: [],
      allowMediaUrls: true,
    } satisfies ChannelSendInput);
  const sent = (): unknown =>
    (execute.mock.calls[0]![0] as { message: unknown }).message;

  beforeEach(() => {
    execute.mockReset().mockResolvedValue({});
  });

  it("sends a GIF as the video it is", async () => {
    await send({
      type: "gif",
      media: { url: "https://x.test/a.mp4" },
      caption: "oi",
    });
    expect(sent()).toEqual({
      type: "video",
      media: { url: "https://x.test/a.mp4" },
      caption: "oi",
    });
  });

  it("keeps who sent it from the dashboard", async () => {
    await sut.send({
      accountId: "a",
      deviceId: "d",
      to: "5511999990000",
      message: { type: "text", text: "oi" },
      idempotencyKey: "k",
      source: "dashboard",
      allowedRecipients: [],
      allowMediaUrls: true,
      userId: "u-1",
    });
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u-1" }),
    );
  });

  it("sends a reaction to the message it names", async () => {
    await send({ type: "reaction", targetMessageId: TARGET, emoji: "👍" });
    expect(sent()).toEqual({
      type: "reaction",
      messageId: TARGET,
      emoji: "👍",
    });
  });

  it("refuses a type it does not know, before anything is sent", async () => {
    await expect(
      send({ type: "poll" } as unknown as ChannelMessage),
    ).rejects.toMatchObject({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED });
    expect(execute).not.toHaveBeenCalled();
  });

  it("the heart is Instagram's, and more than 3 buttons a validation error", async () => {
    await expect(send({ type: "heart" })).rejects.toMatchObject({
      code: ErrorCodes.CHANNEL_NOT_SUPPORTED,
    });
    await expect(
      send({
        type: "buttons",
        text: "Qual?",
        buttons: ["a", "b", "c", "d"].map((id) => ({ id, title: id })),
      }),
    ).rejects.toMatchObject({ statusCode: 422 });
    expect(execute).not.toHaveBeenCalled();
  });

  it("sends a failed message again through the same use case", async () => {
    const request = {
      accountId: "a",
      deviceId: "d",
      messageId: "failed-1",
      idempotencyKey: "again-1",
      source: "dashboard" as const,
      allowedRecipients: [],
      userId: "u1",
    };
    await expect(sut.resend(request)).resolves.toEqual({
      messageId: "m2",
      status: "SERVER_ACK",
    });
    expect(resend).toHaveBeenCalledExactlyOnceWith(request);
  });
});
