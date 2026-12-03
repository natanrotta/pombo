import { PassThrough, Readable } from "node:stream";
import type { Request, Response } from "express";
import { container } from "tsyringe";
import {
  DeleteInstagramDeviceUseCase,
  InstagramLoginSignupUseCase,
  InstagramSignupUseCase,
  ListSignupInstagramAccountsUseCase,
  RegisterInstagramDeviceUseCase,
  RunInstagramHealthCheckUseCase,
  UpdateInstagramCredentialsUseCase,
} from "@modules/instagram/application/use-case/devices";
import {
  GetInstagramInteractionsByIdsUseCase,
  ReplyInstagramInteractionUseCase,
} from "@modules/instagram/application/use-case/interactions";
import {
  DownloadInstagramMediaUseCase,
  MarkInstagramChatReadUseCase,
  PreviewInstagramPostUseCase,
} from "@modules/instagram/application/use-case/messages";
import { BadRequestError } from "@shared/error";
import { InstagramController } from "./instagram.controller";

const execute = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => ({ execute })) },
}));

function setup({
  body = {},
  params = {},
  headers = {},
}: {
  body?: unknown;
  params?: Record<string, string>;
  headers?: Record<string, string>;
} = {}) {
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

describe("InstagramController", () => {
  const controller = new InstagramController();
  const data = { some: "data" };

  beforeEach(() => {
    vi.clearAllMocks();
    execute.mockReset().mockResolvedValue(data);
  });

  it("registers for the caller's account and user", async () => {
    const body = { name: "IG", instagramId: "178", token: "t" };
    const { req, res, response } = setup({ body });
    await controller.register(req, response);
    expect(container.resolve).toHaveBeenCalledWith(
      RegisterInstagramDeviceUseCase,
    );
    expect(execute).toHaveBeenCalledWith("account-1", "user-1", body);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("lists the accounts of a login with Facebook", async () => {
    const { req, res, response } = setup({ body: { accessToken: "user" } });
    await controller.listSignupAccounts(req, response);
    expect(container.resolve).toHaveBeenCalledWith(
      ListSignupInstagramAccountsUseCase,
    );
    expect(execute).toHaveBeenCalledWith("user");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("connects an account of a login for the caller", async () => {
    const body = { name: "IG", instagramId: "178", accessToken: "user" };
    const { req, res, response } = setup({ body });
    await controller.signup(req, response);
    expect(container.resolve).toHaveBeenCalledWith(InstagramSignupUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "user-1", body);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("connects an account of Instagram's own login for the caller", async () => {
    const body = {
      name: "",
      code: "c",
      redirectUri: "https://x/oauth/instagram",
    };
    const { req, res, response } = setup({ body });
    await controller.instagramLoginSignup(req, response);
    expect(container.resolve).toHaveBeenCalledWith(InstagramLoginSignupUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "user-1", body);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("replaces the token and deletes the device", async () => {
    const update = setup({ body: { token: "new" } });
    await controller.updateCredentials(update.req, update.response);
    expect(container.resolve).toHaveBeenCalledWith(
      UpdateInstagramCredentialsUseCase,
    );
    expect(execute).toHaveBeenCalledWith(
      "account-1",
      "user-1",
      "device-1",
      "new",
    );

    const remove = setup();
    await controller.remove(remove.req, remove.response);
    expect(container.resolve).toHaveBeenCalledWith(
      DeleteInstagramDeviceUseCase,
    );
    expect(remove.res.status).toHaveBeenCalledWith(204);
  });

  it("checks now the health of the caller's device only", async () => {
    const { req, res, response } = setup();
    await controller.checkHealth(req, response);
    expect(container.resolve).toHaveBeenCalledWith(
      RunInstagramHealthCheckUseCase,
    );
    expect(execute).toHaveBeenCalledWith("account-1", "device-1");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("reply refuses a request without its key: a retry would repeat it", async () => {
    const { req, response } = setup({ body: {} });
    await expect(controller.reply(req, response)).rejects.toBeInstanceOf(
      BadRequestError,
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it("marks a chat as read", async () => {
    const { req, response } = setup({ body: { chatId: "chat-1" } });
    await controller.markRead(req, response);
    expect(container.resolve).toHaveBeenCalledWith(
      MarkInstagramChatReadUseCase,
    );
    expect(execute).toHaveBeenCalledWith("account-1", "device-1", "chat-1");
  });

  it("reads and answers comments of the account only", async () => {
    const list = setup({ body: { ids: ["i-1"] } });
    await controller.getInteractionsByIds(list.req, list.response);
    expect(container.resolve).toHaveBeenCalledWith(
      GetInstagramInteractionsByIdsUseCase,
    );
    expect(execute).toHaveBeenCalledWith("account-1", "device-1", ["i-1"]);

    const reply = setup({
      body: { kind: "PUBLIC", text: "oi" },
      params: { interactionId: "i-1" },
      headers: { "idempotency-key": "key-2" },
    });
    await controller.reply(reply.req, reply.response);
    expect(container.resolve).toHaveBeenCalledWith(
      ReplyInstagramInteractionUseCase,
    );
    expect(execute).toHaveBeenCalledWith({
      accountId: "account-1",
      deviceId: "device-1",
      interactionId: "i-1",
      reply: { kind: "PUBLIC", text: "oi" },
      idempotencyKey: "key-2",
      source: "dashboard",
      userId: "user-1",
    });
  });

  it.each([
    [
      "previewPost",
      PreviewInstagramPostUseCase,
      { mediaId: "1790000" },
      ["account-1", "device-1", "1790000"],
    ],
    [
      "previewMedia",
      DownloadInstagramMediaUseCase,
      { messageId: "m-1" },
      ["account-1", "device-1", "m-1", { preview: true }],
    ],
  ] as const)(
    "%s streams a picture that the browser may keep for a while",
    async (method, useCase, params, args) => {
      execute.mockResolvedValue({
        body: Readable.from(["x"]),
        fileName: null,
        mimeType: "image/jpeg",
      });
      const { req } = setup({ params });
      const set = vi.fn();
      const res = Object.assign(new PassThrough(), {
        status: vi.fn().mockReturnThis(),
        set,
      });
      await controller[method](req, res as unknown as Response);
      expect(container.resolve).toHaveBeenCalledWith(useCase);
      expect(execute).toHaveBeenCalledWith(...args);
      expect(set).toHaveBeenCalledWith(
        expect.objectContaining({ "Cache-Control": "private, max-age=300" }),
      );
    },
  );
});
