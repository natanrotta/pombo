import { Request, Response } from "express";
import { MessageController } from "./message.controller";
import { ErrorCodes } from "@shared/error/error-codes";

const mockExecute = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => ({ execute: mockExecute })) },
}));

function mockReqRes(overrides: Partial<Request> = {}) {
  const req = {
    body: {},
    params: { id: "d1" },
    header: () => undefined,
    auth: { userId: "u-1", accountId: "acc-1", language: "pt-BR" },
    ...overrides,
  } as unknown as Request;
  const json = vi.fn();
  const send = vi.fn();
  const res = { json, send, set: vi.fn() } as unknown as Response;
  const status = vi.fn().mockReturnValue(res);
  (res as { status: unknown }).status = status;
  (res.set as ReturnType<typeof vi.fn>).mockReturnValue(res);
  return { req, res, status, json, send };
}

const withKey = (body: unknown): Partial<Request> => ({
  body,
  header: ((name: string) =>
    name === "idempotency-key" ? " key-1 " : undefined) as Request["header"],
});

describe("MessageController", () => {
  const controller = new MessageController();

  beforeEach(() => vi.clearAllMocks());

  it("send goes through the channel of the device, with no token limits", async () => {
    mockExecute.mockResolvedValue({ messageId: "m", status: "PENDING" });
    const body = {
      to: { chatJid: "1@g.us" },
      message: { type: "sticker", media: { id: "u-1" } },
    };
    const { req, res, status, json } = mockReqRes(withKey(body));

    await controller.send(req, res);

    expect(mockExecute).toHaveBeenCalledWith({
      accountId: "acc-1",
      deviceId: "d1",
      to: body.to,
      message: body.message,
      replyToMessageId: undefined,
      idempotencyKey: "key-1",
      source: "dashboard",
      allowedRecipients: [],
      recipientRule: "anyone",
      allowMediaUrls: true,
      userId: "u-1",
    });
    expect(status).toHaveBeenCalledWith(202);
    expect(json).toHaveBeenCalledWith({
      ok: true,
      data: {
        messageId: "m",
        status: "PENDING",
        chatId: null,
        recipient: null,
      },
    });
  });

  it("send passes the message it quotes to the channel", async () => {
    mockExecute.mockResolvedValue({ messageId: "m", status: "PENDING" });
    const body = {
      to: { chatId: "c-1" },
      message: { type: "text", text: "sim" },
      replyToMessageId: "q-1",
    };
    const { req, res } = mockReqRes(withKey(body));

    await controller.send(req, res);

    expect(mockExecute).toHaveBeenCalledWith(
      expect.objectContaining({ replyToMessageId: "q-1" }),
    );
  });

  it("send refuses a send without an Idempotency-Key", async () => {
    const { req, res } = mockReqRes({ body: {} });
    await expect(controller.send(req, res)).rejects.toMatchObject({
      code: ErrorCodes.BAD_REQUEST,
    });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("getSent reads a send of the session's account", async () => {
    mockExecute.mockResolvedValue({ messageId: "m1", status: "READ" });
    const { req, res, json } = mockReqRes({
      params: { id: "d1", messageId: "m1" },
    });

    await controller.getSent(req, res);

    expect(mockExecute).toHaveBeenCalledWith("acc-1", "d1", "m1");
    expect(json).toHaveBeenCalledWith({
      ok: true,
      data: { messageId: "m1", status: "READ" },
    });
  });

  it("upload keeps the body as the account's file, as 201", async () => {
    mockExecute.mockResolvedValue({ id: "u-1" });
    const headers: Record<string, string> = {
      "content-type": "image/webp",
      "content-length": "2048",
      "x-file-name": "figurinha%20%C3%A9.webp",
    };
    const { req, res, status } = mockReqRes({
      header: ((name: string) =>
        headers[name.toLowerCase()]) as Request["header"],
    });

    await controller.upload(req, res);

    expect(mockExecute).toHaveBeenCalledWith("acc-1", {
      body: req,
      contentType: "image/webp",
      fileName: "figurinha é.webp",
      sizeBytes: 2048,
    });
    expect(status).toHaveBeenCalledWith(201);
  });

  it("an upload without a name has none", async () => {
    mockExecute.mockResolvedValue({ id: "u-1" });
    const { req, res } = mockReqRes();
    await controller.upload(req, res);
    expect(mockExecute).toHaveBeenCalledWith(
      "acc-1",
      expect.objectContaining({ fileName: null }),
    );
  });

  describe("resend", () => {
    const params = { id: "d1", messageId: "failed-1" };

    it("sends it again as the session's user, under the new key, as 202", async () => {
      mockExecute.mockResolvedValue({
        messageId: "m2",
        status: "SERVER_ACK",
        chatId: "c-1",
      });
      const { req, res, status, json } = mockReqRes({
        ...withKey({}),
        params,
      });

      await controller.resend(req, res);

      expect(mockExecute).toHaveBeenCalledExactlyOnceWith({
        accountId: "acc-1",
        deviceId: "d1",
        messageId: "failed-1",
        idempotencyKey: "key-1",
        source: "dashboard",
        allowedRecipients: [],
        recipientRule: "anyone",
        userId: "u-1",
      });
      expect(status).toHaveBeenCalledWith(202);
      expect(json).toHaveBeenCalledWith({
        ok: true,
        data: {
          messageId: "m2",
          status: "SERVER_ACK",
          chatId: "c-1",
          recipient: null,
        },
      });
    });

    it("refuses one without an Idempotency-Key", async () => {
      const { req, res } = mockReqRes({ params });
      await expect(controller.resend(req, res)).rejects.toMatchObject({
        code: ErrorCodes.BAD_REQUEST,
      });
      expect(mockExecute).not.toHaveBeenCalled();
    });
  });
});
