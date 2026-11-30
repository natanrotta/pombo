import { PassThrough, Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import type { Request, Response } from "express";
import { container } from "tsyringe";
import {
  ListChatsUseCase,
  ListMessagesUseCase,
} from "@modules/conversations/application/use-case/conversations";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import {
  DownloadOfficialMediaUseCase,
  GetOfficialMessageUseCase,
  MarkOfficialChatReadUseCase,
  SendOfficialMessageUseCase,
  UploadOfficialMediaUseCase,
} from "@modules/whatsapp-official/application/use-case/messages";
import { ListTemplatesUseCase } from "@modules/whatsapp-official/application/use-case/templates";
import { UnauthorizedError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { PublicOfficialController } from "./public-official.controller";

const { execute, resolve } = vi.hoisted(() => ({
  execute: vi.fn(),
  resolve: vi.fn(),
}));

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve },
}));

const access = {
  tokenId: "token-1",
  accountId: "account-1",
  scopes: ["read", "send"],
  deviceIds: ["official-1"],
  allowedRecipients: ["5511988887777"],
  allowMediaUrls: true,
};

const devices = new InMemoryDevicesRepository();
devices.seedOfficial({ id: "official-1", accountId: "account-1" });
devices.seedOfficial({ id: "official-2", accountId: "account-2" });
devices.seed({ id: "unofficial-1", accountId: "account-1" });

function setup(
  overrides: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  const req = {
    body: {},
    params: { deviceId: "official-1" },
    header: (name: string) => headers[name],
    apiAuth: access,
    ...overrides,
  } as unknown as Request;
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  return { req, res, response: res as unknown as Response };
}

const ACTIONS = [
  "listChats",
  "listMessages",
  "markRead",
  "send",
  "listTemplates",
  "uploadMedia",
  "downloadMedia",
] as const;

describe("PublicOfficialController", () => {
  const controller = new PublicOfficialController();
  const data = { some: "data" };

  beforeEach(() => {
    execute.mockReset().mockResolvedValue(data);
    resolve
      .mockReset()
      .mockImplementation((token: unknown) =>
        token === "DevicesRepository" ? devices : { execute },
      );
  });

  describe.each(ACTIONS)("%s", (action) => {
    it("never reaches an unofficial device", async () => {
      const { req, res, response } = setup({
        params: { deviceId: "unofficial-1" },
      });
      await expect(controller[action](req, response)).rejects.toMatchObject({
        code: ErrorCodes.DEVICE_TYPE_MISMATCH,
      });
      expect(execute).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
    });

    it.each(["official-2", "official-3"])(
      "does not find %s",
      async (deviceId) => {
        const { req, response } = setup({ params: { deviceId } });
        await expect(controller[action](req, response)).rejects.toMatchObject({
          statusCode: 404,
          code: ErrorCodes.DEVICE_NOT_FOUND,
        });
        expect(execute).not.toHaveBeenCalled();
      },
    );

    it("needs a token", async () => {
      const { req, response } = setup({ apiAuth: undefined });
      await expect(controller[action](req, response)).rejects.toBeInstanceOf(
        UnauthorizedError,
      );
    });
  });

  it.each([
    // The same use case serves the unofficial ones, which are its default.
    ["listChats", ListChatsUseCase, ["WHATSAPP_OFFICIAL"]],
    ["listMessages", ListMessagesUseCase, []],
  ] as const)(
    "%s reads the inbox of the device",
    async (action, useCase, extra) => {
      const { req, res, response } = setup({ body: { limit: 5 } });
      await controller[action](req, response);

      expect(container.resolve).toHaveBeenCalledWith(useCase);
      expect(execute).toHaveBeenCalledWith(
        "account-1",
        "official-1",
        { limit: 5 },
        ...extra,
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ ok: true, data });
    },
  );

  it("listTemplates", async () => {
    const { req, res, response } = setup();
    await controller.listTemplates(req, response);

    expect(container.resolve).toHaveBeenCalledWith(ListTemplatesUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "official-1");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("uploadMedia hands over the request itself, which is the file", async () => {
    const { req, res, response } = setup(
      {},
      {
        "content-type": "image/png",
        "content-length": "42",
        "x-file-name": "p%C3%A1gina.png",
      },
    );
    await controller.uploadMedia(req, response);

    expect(container.resolve).toHaveBeenCalledWith(UploadOfficialMediaUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "official-1", {
      body: req,
      contentType: "image/png",
      fileName: "página.png",
      sizeBytes: 42,
    });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("downloadMedia writes the file as a download", async () => {
    execute.mockResolvedValue({
      body: Readable.from([Buffer.from("file")]),
      fileName: "a.html",
    });
    const { req } = setup({
      params: { deviceId: "official-1", messageId: "message-1" },
    });
    const res = Object.assign(new PassThrough(), {
      status: vi.fn().mockReturnThis(),
      set: vi.fn().mockReturnThis(),
    });
    await Promise.all([
      controller.downloadMedia(req, res as unknown as Response),
      buffer(res).then((file) => expect(file.toString()).toBe("file")),
    ]);

    expect(container.resolve).toHaveBeenCalledWith(
      DownloadOfficialMediaUseCase,
    );
    expect(execute).toHaveBeenCalledWith(
      "account-1",
      "official-1",
      "message-1",
    );
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        "Content-Type": "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
      }),
    );
  });

  it("markRead has the limits of the token", async () => {
    const { req, res, response } = setup({ body: { chatId: "chat-1" } });
    await controller.markRead(req, response);

    expect(container.resolve).toHaveBeenCalledWith(MarkOfficialChatReadUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "official-1", "chat-1", [
      "5511988887777",
    ]);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  describe("send", () => {
    const message = { type: "text", text: "oi" };

    it("has the limits of the token, whatever the body says", async () => {
      const { req, res, response } = setup(
        {
          body: {
            message,
            accountId: "account-2",
            deviceId: "official-2",
            source: "dashboard",
            allowedRecipients: [],
            allowMediaUrls: false,
          },
        },
        { "idempotency-key": " key-1 " },
      );
      await controller.send(req, response);

      expect(container.resolve).toHaveBeenCalledWith(
        SendOfficialMessageUseCase,
      );
      expect(execute).toHaveBeenCalledWith({
        message,
        accountId: "account-1",
        deviceId: "official-1",
        idempotencyKey: "key-1",
        source: "api",
        allowedRecipients: ["5511988887777"],
        allowMediaUrls: true,
      });
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({ ok: true, data });
    });

    it("without a key, each request is another one", async () => {
      const withoutKey: Record<string, string>[] = [
        {},
        { "idempotency-key": " " },
      ];
      for (const headers of withoutKey) {
        const { req, response } = setup({ body: { message } }, headers);
        await controller.send(req, response);
      }
      const keys = execute.mock.calls.map(
        ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
      );
      expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
      expect(keys[1]).toMatch(/^[0-9a-f-]{36}$/);
      expect(keys[0]).not.toBe(keys[1]);
    });
  });

  describe("getMessage", () => {
    it("only of the devices that the token reaches", async () => {
      const { req, res, response } = setup({ params: { id: "message-1" } });
      await controller.getMessage(req, response);

      expect(container.resolve).toHaveBeenCalledWith(GetOfficialMessageUseCase);
      expect(execute).toHaveBeenCalledWith(
        "account-1",
        "message-1",
        expect.any(Function),
      );
      const canUse = execute.mock.calls[0]![2] as (id: string) => boolean;
      expect(canUse("official-1")).toBe(true);
      expect(canUse("official-9")).toBe(false);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ ok: true, data });
    });

    it("needs a token", async () => {
      const { req, response } = setup({ apiAuth: undefined });
      await expect(controller.getMessage(req, response)).rejects.toBeInstanceOf(
        UnauthorizedError,
      );
    });
  });
});
