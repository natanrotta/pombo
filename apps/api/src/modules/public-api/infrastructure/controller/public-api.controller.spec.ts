import { Readable } from "node:stream";
import type { Request, Response } from "express";
import { CHANNEL_CAPABILITIES } from "@pingo/shared-types";
import { streamDownload } from "@core/http/helpers/file-transfer";
import { PublicApiController } from "./public-api.controller";

const useCase = { execute: vi.fn(), byMessage: vi.fn() };

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => useCase) },
}));

vi.mock("@core/http/helpers/file-transfer", () => ({
  streamDownload: vi.fn(),
}));

const access = {
  tokenId: "t1",
  accountId: "acc-1",
  scopes: ["read", "send"],
  deviceIds: ["d1"],
  allowedRecipients: ["5511999990000"],
  recipientRule: "known",
  allowMediaUrls: false,
};

function mockReqRes(
  overrides: Partial<Request> = {},
  headers: Record<string, string> = {},
) {
  const req = {
    body: {},
    query: {},
    params: { deviceId: "d1" },
    header: (name: string) => headers[name.toLowerCase()],
    apiAuth: access,
    ...overrides,
  } as unknown as Request;
  const json = vi.fn();
  const send = vi.fn();
  const res = {
    json,
    send,
    on: vi.fn(),
    locals: { device: { id: "d1", type: "WHATSAPP" } },
  } as unknown as Response;
  const status = vi.fn().mockReturnValue(res);
  const set = vi.fn().mockReturnValue(res);
  Object.assign(res, { status, set });
  return { req, res, status, json, send, set };
}

describe("PublicApiController", () => {
  const controller = new PublicApiController();

  beforeEach(() => vi.clearAllMocks());

  it("lists only the token's devices, with what each can do and no settings", async () => {
    useCase.execute.mockResolvedValue([
      {
        id: "d1",
        type: "WHATSAPP_OFFICIAL",
        name: "um",
        webhooks: { onSend: "https://x" },
      },
      { id: "d2", type: "WHATSAPP", name: "dois" },
    ]);
    const { req, res, json } = mockReqRes();

    await controller.listDevices(req, res);

    expect(useCase.execute).toHaveBeenCalledWith("acc-1");
    const { data } = json.mock.calls[0]![0] as {
      data: Record<string, unknown>[];
    };
    expect(data.map((device) => device["id"])).toEqual(["d1"]);
    expect(data[0]).not.toHaveProperty("webhooks");
    expect(data[0]).not.toHaveProperty("outreachPausedUntil");
    expect(data[0]!["capabilities"]).toEqual(
      CHANNEL_CAPABILITIES.WHATSAPP_OFFICIAL,
    );
  });

  it("lists the chats of the device's type", async () => {
    useCase.execute.mockResolvedValue([]);
    const { req, res } = mockReqRes({ body: { limit: 10 } });
    res.locals["device"] = { id: "d1", type: "INSTAGRAM" };

    await controller.listChats(req, res);

    expect(useCase.execute).toHaveBeenCalledWith(
      "acc-1",
      "d1",
      { limit: 10 },
      "INSTAGRAM",
    );
  });

  it("marks a chat as read within the token's recipients and rule", async () => {
    useCase.execute.mockResolvedValue({ read: 2 });
    const { req, res, json } = mockReqRes({ body: { chatJid: "ana@lid" } });

    await controller.markRead(req, res);

    expect(useCase.execute).toHaveBeenCalledWith(
      "acc-1",
      "d1",
      { chatJid: "ana@lid" },
      { allowedRecipients: ["5511999990000"], recipientRule: "known" },
    );
    expect(json).toHaveBeenCalledWith({ ok: true, data: { read: 2 } });
  });

  describe("send", () => {
    const body = {
      to: { phone: "+5511999990000" },
      message: { type: "image", media: { id: "u-1" } },
      replyToMessageId: "q-1",
    };

    it("queues through the channel with the token's limits, as 202", async () => {
      useCase.execute.mockResolvedValue({
        messageId: "m-1",
        status: "PENDING",
      });
      const { req, res, status, json } = mockReqRes(
        { body },
        { "idempotency-key": " key-1 " },
      );

      await controller.send(req, res);

      expect(useCase.execute).toHaveBeenCalledWith({
        accountId: "acc-1",
        deviceId: "d1",
        to: body.to,
        message: body.message,
        replyToMessageId: "q-1",
        lastMessageId: undefined,
        idempotencyKey: "key-1",
        source: "api",
        allowedRecipients: ["5511999990000"],
        recipientRule: "known",
        allowMediaUrls: false,
      });
      expect(status).toHaveBeenCalledWith(202);
      expect(json).toHaveBeenCalledWith({
        ok: true,
        data: {
          messageId: "m-1",
          status: "PENDING",
          chatId: null,
          recipient: null,
        },
      });
    });

    it("without a key, each request is its own send", async () => {
      useCase.execute.mockResolvedValue({ messageId: "m", status: "PENDING" });
      const { req, res } = mockReqRes({ body });
      await controller.send(req, res);
      await controller.send(req, res);
      const [first, second] = useCase.execute.mock.calls.map(
        ([input]) => input.idempotencyKey,
      );
      expect(first).toEqual(expect.any(String));
      expect(second).not.toBe(first);
    });
  });

  describe("resend", () => {
    const params = { deviceId: "d1", messageId: "failed-1" };

    it("sends it again with the token's limits, as 202", async () => {
      useCase.execute.mockResolvedValue({
        messageId: "m-2",
        status: "PENDING",
        chatId: "c-1",
      });
      const { req, res, status, json } = mockReqRes(
        { params },
        { "idempotency-key": " again-1 " },
      );

      await controller.resend(req, res);

      expect(useCase.execute).toHaveBeenCalledExactlyOnceWith({
        accountId: "acc-1",
        deviceId: "d1",
        messageId: "failed-1",
        idempotencyKey: "again-1",
        source: "api",
        allowedRecipients: ["5511999990000"],
        recipientRule: "known",
      });
      expect(status).toHaveBeenCalledWith(202);
      expect(json).toHaveBeenCalledWith({
        ok: true,
        data: {
          messageId: "m-2",
          status: "PENDING",
          chatId: "c-1",
          recipient: null,
        },
      });
    });

    it("without a key, each request is its own send", async () => {
      useCase.execute.mockResolvedValue({ messageId: "m", status: "PENDING" });
      const { req, res } = mockReqRes({ params });
      await controller.resend(req, res);
      await controller.resend(req, res);
      const [first, second] = useCase.execute.mock.calls.map(
        ([input]) => input.idempotencyKey,
      );
      expect(first).toEqual(expect.any(String));
      expect(second).not.toBe(first);
    });
  });

  it("reads where a send is, in the device", async () => {
    useCase.execute.mockResolvedValue({ messageId: "m-1", status: "SENT" });
    const { req, res } = mockReqRes({
      params: { deviceId: "d1", messageId: "m-1" },
    });
    await controller.getMessage(req, res);
    expect(useCase.execute).toHaveBeenCalledWith("acc-1", "d1", "m-1");
  });

  it("deletes with the scope asked, as 204", async () => {
    useCase.execute.mockResolvedValue(null);
    const { req, res, status, send } = mockReqRes({
      params: { deviceId: "d1", messageId: "m-1" },
      query: { for: "me" },
    });
    await controller.deleteMessage(req, res);
    expect(useCase.execute).toHaveBeenCalledWith({
      accountId: "acc-1",
      deviceId: "d1",
      messageId: "m-1",
      scope: "me",
      allowedRecipients: ["5511999990000"],
      recipientRule: "known",
      source: "api",
      idempotencyKey: expect.any(String),
    });
    expect(status).toHaveBeenCalledWith(204);
    expect(send).toHaveBeenCalled();
  });

  it("queues a delete for everyone, as 202 with the send to follow", async () => {
    useCase.execute.mockResolvedValue({ messageId: "s-1", status: "PENDING" });
    const { req, res, status, json } = mockReqRes({
      params: { deviceId: "d1", messageId: "m-1" },
      query: { for: "everyone" },
    });
    await controller.deleteMessage(req, res);
    expect(status).toHaveBeenCalledWith(202);
    expect(json).toHaveBeenCalledWith({
      ok: true,
      data: {
        messageId: "s-1",
        status: "PENDING",
        chatId: null,
        recipient: null,
      },
    });
  });

  it("reacts to a message, as 202", async () => {
    useCase.execute.mockResolvedValue({ messageId: "r-1", status: "PENDING" });
    const { req, res, status } = mockReqRes(
      { params: { deviceId: "d1", messageId: "m-1" }, body: { emoji: "👍" } },
      { "idempotency-key": "key-1" },
    );
    await controller.react(req, res);
    expect(useCase.execute).toHaveBeenCalledWith({
      accountId: "acc-1",
      deviceId: "d1",
      messageId: "m-1",
      emoji: "👍",
      idempotencyKey: "key-1",
      source: "api",
      allowedRecipients: ["5511999990000"],
      recipientRule: "known",
    });
    expect(status).toHaveBeenCalledWith(202);
  });

  it("downloads a file as data, with its declared type in a header", async () => {
    const file = {
      kind: "file",
      body: Readable.from([]),
      mimeType: "text/html",
      fileName: "a.html",
    };
    useCase.byMessage.mockResolvedValue(file);
    const { req, res, set } = mockReqRes({
      params: { deviceId: "d1", messageId: "m-1" },
    });

    await controller.downloadMedia(req, res);

    expect(useCase.byMessage).toHaveBeenCalledWith("acc-1", "d1", "m-1");
    expect(set).toHaveBeenCalledWith("X-Media-Type", "text%2Fhtml");
    expect(streamDownload).toHaveBeenCalledWith(res, file);
  });

  it("lists the templates of the device", async () => {
    useCase.execute.mockResolvedValue({ templates: [] });
    const { req, res } = mockReqRes();
    await controller.listTemplates(req, res);
    expect(useCase.execute).toHaveBeenCalledWith("acc-1", "d1");
  });
});
