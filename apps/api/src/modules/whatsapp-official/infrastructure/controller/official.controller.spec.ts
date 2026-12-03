import type { Request, Response } from "express";
import { container } from "tsyringe";
import {
  DeleteOfficialDeviceUseCase,
  GetOfficialSetupUseCase,
  ListSignupNumbersUseCase,
  OfficialSignupUseCase,
  RegisterOfficialDeviceUseCase,
  RunOfficialHealthCheckUseCase,
  UpdateOfficialCredentialsUseCase,
} from "@modules/whatsapp-official/application/use-case/devices";
import {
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

  it("listSignupNumbers", async () => {
    const { req, res, response } = setup({ body: { accessToken: "user" } });
    await controller.listSignupNumbers(req, response);

    expect(container.resolve).toHaveBeenCalledWith(ListSignupNumbersUseCase);
    expect(execute).toHaveBeenCalledWith("user");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("signup", async () => {
    const body = { name: "Loja", code: "code" };
    const { req, res, response } = setup({ body });
    await controller.signup(req, response);

    expect(container.resolve).toHaveBeenCalledWith(OfficialSignupUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "user-1", body);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("updateCredentials", async () => {
    const { req, res, response } = setup({ body: { token: "secret" } });
    await controller.updateCredentials(req, response);

    expect(container.resolve).toHaveBeenCalledWith(
      UpdateOfficialCredentialsUseCase,
    );
    expect(execute).toHaveBeenCalledWith("account-1", "user-1", "device-1", {
      token: "secret",
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("checkHealth asks for the caller's device only", async () => {
    const { req, res, response } = setup();
    await controller.checkHealth(req, response);

    expect(container.resolve).toHaveBeenCalledWith(
      RunOfficialHealthCheckUseCase,
    );
    expect(execute).toHaveBeenCalledWith("account-1", "device-1");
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
});
