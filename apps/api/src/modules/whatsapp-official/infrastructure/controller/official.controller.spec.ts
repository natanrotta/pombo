import { Readable, Writable } from "node:stream";
import type { Request, Response } from "express";
import { container } from "tsyringe";
import {
  DeleteOfficialDeviceUseCase,
  GetOfficialSetupUseCase,
  RegisterOfficialDeviceUseCase,
  UpdateOfficialCredentialsUseCase,
} from "@modules/whatsapp-official/application/use-case/devices";
import {
  DownloadOfficialMediaUseCase,
  GetOfficialMessageUseCase,
  MarkOfficialChatReadUseCase,
  SendOfficialMessageUseCase,
  UploadOfficialMediaUseCase,
} from "@modules/whatsapp-official/application/use-case/messages";
import {
  ListAccountTemplatesUseCase,
  ListTemplatesUseCase,
  SyncAccountTemplatesUseCase,
} from "@modules/whatsapp-official/application/use-case/templates";
import { BadRequestError } from "@shared/error";
import { OfficialController } from "./official.controller";

const execute = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => ({ execute })) },
}));

interface RequestParts {
  body?: unknown;
  params?: Record<string, string>;
  headers?: Record<string, string>;
}

function setup({ body = {}, params = {}, headers = {} }: RequestParts = {}) {
  const req = {
    auth: { accountId: "account-1", userId: "user-1" },
    body,
    params: { id: "device-1", ...params },
    header: (name: string) => headers[name],
  } as unknown as Request;
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
  };
  return { req, res, response: res as unknown as Response };
}

/** A response that can be written to. */
class FakeResponse extends Writable {
  statusCode = 0;
  headers: Record<string, string> = {};
  readonly chunks: Buffer[] = [];

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  set(headers: Record<string, string>): this {
    this.headers = headers;
    return this;
  }

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.chunks.push(chunk);
    done();
  }
}

describe("OfficialController", () => {
  const controller = new OfficialController();
  const data = { some: "data" };

  beforeEach(() => {
    vi.clearAllMocks();
    execute.mockReset().mockResolvedValue(data);
  });

  it("getSetup", async () => {
    execute.mockReturnValue(data);
    const { req, res, response } = setup();
    await controller.getSetup(req, response);

    expect(container.resolve).toHaveBeenCalledWith(GetOfficialSetupUseCase);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("register", async () => {
    const { req, res, response } = setup({ body: { name: "Loja" } });
    await controller.register(req, response);

    expect(container.resolve).toHaveBeenCalledWith(
      RegisterOfficialDeviceUseCase,
    );
    expect(execute).toHaveBeenCalledWith("account-1", "user-1", {
      name: "Loja",
    });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("updateCredentials", async () => {
    const { req, res, response } = setup({ body: { token: "secret" } });
    await controller.updateCredentials(req, response);

    expect(container.resolve).toHaveBeenCalledWith(
      UpdateOfficialCredentialsUseCase,
    );
    expect(execute).toHaveBeenCalledWith(
      "account-1",
      "user-1",
      "device-1",
      "secret",
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("remove", async () => {
    const { req, res, response } = setup();
    await controller.remove(req, response);

    expect(container.resolve).toHaveBeenCalledWith(DeleteOfficialDeviceUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "user-1", "device-1");
    expect(res.status).toHaveBeenCalledWith(204);
    expect(res.send).toHaveBeenCalledWith();
  });

  describe("send", () => {
    const message = { type: "text", text: "oi" };

    it("sends as the user, whatever the body says", async () => {
      const { req, res, response } = setup({
        body: {
          message,
          accountId: "account-2",
          deviceId: "device-2",
          source: "api",
          userId: "user-2",
        },
        headers: { "idempotency-key": " key-1 " },
      });
      await controller.send(req, response);

      expect(container.resolve).toHaveBeenCalledWith(
        SendOfficialMessageUseCase,
      );
      expect(execute).toHaveBeenCalledWith({
        message,
        accountId: "account-1",
        deviceId: "device-1",
        idempotencyKey: "key-1",
        source: "dashboard",
        userId: "user-1",
      });
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({ ok: true, data });
    });

    it.each<Record<string, string>>([{}, { "idempotency-key": "  " }])(
      "needs a key: %j",
      async (headers) => {
        const { req, response } = setup({ body: { message }, headers });
        await expect(controller.send(req, response)).rejects.toBeInstanceOf(
          BadRequestError,
        );
        expect(execute).not.toHaveBeenCalled();
      },
    );
  });

  it("getMessage", async () => {
    const { req, res, response } = setup({ params: { id: "message-1" } });
    await controller.getMessage(req, response);

    expect(container.resolve).toHaveBeenCalledWith(GetOfficialMessageUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "message-1");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("markRead", async () => {
    const { req, res, response } = setup({ body: { chatId: "chat-1" } });
    await controller.markRead(req, response);

    expect(container.resolve).toHaveBeenCalledWith(MarkOfficialChatReadUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "device-1", "chat-1");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("listTemplates", async () => {
    const { req, res, response } = setup();
    await controller.listTemplates(req, response);

    expect(container.resolve).toHaveBeenCalledWith(ListTemplatesUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "device-1");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  describe("listAccountTemplates", () => {
    it.each([
      [{ deviceId: "device-2" }, "device-2"],
      [{}, null],
    ])("lists those of %j", async (query, deviceId) => {
      const { req, res, response } = setup();
      (req as { query: unknown }).query = query;
      await controller.listAccountTemplates(req, response);

      expect(container.resolve).toHaveBeenCalledWith(
        ListAccountTemplatesUseCase,
      );
      expect(execute).toHaveBeenCalledWith("account-1", deviceId);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ ok: true, data });
    });
  });

  describe("syncAccountTemplates", () => {
    it.each([
      [{ deviceId: "device-2" }, "device-2"],
      [{}, null],
    ])("imports those of %j", async (body, deviceId) => {
      const { req, res, response } = setup({ body });
      await controller.syncAccountTemplates(req, response);

      expect(container.resolve).toHaveBeenCalledWith(
        SyncAccountTemplatesUseCase,
      );
      expect(execute).toHaveBeenCalledWith("account-1", deviceId);
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({ ok: true, data });
    });
  });

  describe("uploadMedia", () => {
    it("hands over the request itself, which is the file", async () => {
      const { req, res, response } = setup({
        headers: {
          "content-type": "image/png",
          "content-length": "42",
          "x-file-name": encodeURIComponent("férias 🏖️.png"),
        },
      });
      await controller.uploadMedia(req, response);

      expect(container.resolve).toHaveBeenCalledWith(
        UploadOfficialMediaUseCase,
      );
      expect(execute).toHaveBeenCalledWith("account-1", "device-1", {
        body: req,
        contentType: "image/png",
        fileName: "férias 🏖️.png",
        sizeBytes: 42,
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ ok: true, data });
    });

    it("works without headers, for the use case to refuse", async () => {
      const { req, response } = setup();
      await controller.uploadMedia(req, response);
      expect(execute).toHaveBeenCalledWith("account-1", "device-1", {
        body: req,
        contentType: "",
        fileName: "file",
        sizeBytes: 0,
      });
    });

    it("cuts a long name, and never an emoji in half", async () => {
      const { req, response } = setup({
        headers: {
          "x-file-name": encodeURIComponent(`${"a".repeat(239)}🏖️🏖️.png`),
        },
      });
      await controller.uploadMedia(req, response);

      const [, , { fileName }] = execute.mock.calls[0] as [
        string,
        string,
        { fileName: string },
      ];
      expect(fileName).toBe(`${"a".repeat(239)}🏖`);
      expect(() => encodeURIComponent(fileName)).not.toThrow();
    });

    it("refuses a name that is not encoded", async () => {
      const { req, response } = setup({
        headers: { "x-file-name": "100%.png" },
      });
      await expect(controller.uploadMedia(req, response)).rejects.toMatchObject(
        { statusCode: 400 },
      );
      expect(execute).not.toHaveBeenCalled();
    });
  });

  describe("downloadMedia", () => {
    const download = async (
      body: Readable,
      fileName: string | null,
    ): Promise<FakeResponse> => {
      execute.mockResolvedValue({ body, fileName });
      const { req } = setup({ params: { messageId: "message-1" } });
      const res = new FakeResponse();
      await controller.downloadMedia(req, res as unknown as Response);
      return res;
    };

    it("is always a download, whatever the file claims to be", async () => {
      const name = 'página".html\r\nX-Other: 1';
      const res = await download(Readable.from([Buffer.from("<html>")]), name);

      expect(container.resolve).toHaveBeenCalledWith(
        DownloadOfficialMediaUseCase,
      );
      expect(execute).toHaveBeenCalledWith(
        "account-1",
        "device-1",
        "message-1",
      );
      expect(res.statusCode).toBe(200);
      expect(res.headers).toEqual({
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''p%C3%A1gina%22.html%0D%0AX-Other%3A%201`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      });
      expect(Buffer.concat(res.chunks).toString()).toBe("<html>");
      expect(res.writableFinished).toBe(true);
    });

    it("has a name even when the file has none", async () => {
      const res = await download(Readable.from([]), null);
      expect(res.headers["Content-Disposition"]).toBe(
        "attachment; filename*=UTF-8''media",
      );
    });

    it("cuts the connection when the file stops halfway", async () => {
      const body = Readable.from(
        (async function* () {
          yield Buffer.from("half");
          throw new Error("Meta stopped");
        })(),
      );
      const res = await download(body, "a.png");
      expect(res.destroyed).toBe(true);
      expect(res.writableFinished).toBe(false);
    });

    it("stops the download when the person leaves", async () => {
      const body = new Readable({ read() {} });
      execute.mockResolvedValue({ body, fileName: null });
      const { req } = setup({ params: { messageId: "message-1" } });
      const res = new FakeResponse();
      const done = controller.downloadMedia(req, res as unknown as Response);
      body.push("half");
      await vi.waitFor(() => expect(res.chunks).toHaveLength(1));
      res.destroy();
      await done;
      expect(body.destroyed).toBe(true);
    });

    it("answers with an error when there is no file", async () => {
      const error = new Error("gone");
      execute.mockRejectedValue(error);
      const { req } = setup({ params: { messageId: "message-1" } });
      const res = new FakeResponse();
      await expect(
        controller.downloadMedia(req, res as unknown as Response),
      ).rejects.toBe(error);
      expect(res.statusCode).toBe(0);
    });
  });
});
