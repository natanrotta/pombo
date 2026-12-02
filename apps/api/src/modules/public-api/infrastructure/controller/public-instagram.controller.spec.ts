import type { Request, Response } from "express";
import { ListChatsUseCase } from "@modules/conversations/application/use-case/conversations";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import {
  HideInstagramInteractionUseCase,
  ListInstagramInteractionsUseCase,
  ReplyInstagramInteractionUseCase,
} from "@modules/instagram/application/use-case/interactions";
import {
  GetInstagramMessageUseCase,
  SendInstagramMessageUseCase,
} from "@modules/instagram/application/use-case/messages";
import { ErrorCodes } from "@shared/error/error-codes";
import { PublicInstagramController } from "./public-instagram.controller";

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
  deviceIds: ["ig-1"],
  allowedRecipients: ["chat-9"],
  allowMediaUrls: false,
};

const devices = new InMemoryDevicesRepository();
devices.seedInstagram({ id: "ig-1", accountId: "account-1" });
devices.seedInstagram({ id: "ig-2", accountId: "account-2" });
devices.seedOfficial({ id: "official-1", accountId: "account-1" });

function setup(
  overrides: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  const req = {
    body: {},
    params: { deviceId: "ig-1" },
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
  "uploadMedia",
  "downloadMedia",
  "listInteractions",
  "getInteraction",
  "reply",
  "hide",
] as const;

describe("PublicInstagramController", () => {
  const controller = new PublicInstagramController();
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
    it("never reaches a device of WhatsApp", async () => {
      const { req, response } = setup({ params: { deviceId: "official-1" } });
      await expect(controller[action](req, response)).rejects.toMatchObject({
        code: ErrorCodes.DEVICE_TYPE_MISMATCH,
      });
      expect(execute).not.toHaveBeenCalled();
    });

    it("does not find another account's device", async () => {
      const { req, response } = setup({ params: { deviceId: "ig-2" } });
      await expect(controller[action](req, response)).rejects.toMatchObject({
        statusCode: 404,
        code: ErrorCodes.DEVICE_NOT_FOUND,
      });
      expect(execute).not.toHaveBeenCalled();
    });
  });

  it("lists the chats of Instagram", async () => {
    const { req, res, response } = setup({ body: { limit: 5 } });
    await controller.listChats(req, response);
    expect(resolve).toHaveBeenCalledWith(ListChatsUseCase);
    expect(execute).toHaveBeenCalledWith(
      "account-1",
      "ig-1",
      { limit: 5 },
      "INSTAGRAM",
    );
    expect(res.json).toHaveBeenCalledWith({ ok: true, data });
  });

  it("sends with the token's limits", async () => {
    const body = { chatId: "chat-9", message: { type: "text", text: "oi" } };
    const { req, res, response } = setup(
      { body },
      { "idempotency-key": "k-1" },
    );
    await controller.send(req, response);
    expect(resolve).toHaveBeenCalledWith(SendInstagramMessageUseCase);
    expect(execute).toHaveBeenCalledWith({
      ...body,
      accountId: "account-1",
      deviceId: "ig-1",
      idempotencyKey: "k-1",
      source: "api",
      allowedRecipients: ["chat-9"],
      allowMediaUrls: false,
    });
    expect(res.status).toHaveBeenCalledWith(202);
  });

  it("the device of the interactions comes from the path", async () => {
    const { req, response } = setup({ body: { limit: 10 } });
    await controller.listInteractions(req, response);
    expect(resolve).toHaveBeenCalledWith(ListInstagramInteractionsUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", {
      limit: 10,
      deviceId: "ig-1",
    });
  });

  it("answers and hides with the token's limits", async () => {
    const reply = setup(
      {
        body: { kind: "PRIVATE", text: "oi" },
        params: { deviceId: "ig-1", interactionId: "i-1" },
      },
      { "idempotency-key": "k-2" },
    );
    await controller.reply(reply.req, reply.response);
    expect(resolve).toHaveBeenCalledWith(ReplyInstagramInteractionUseCase);
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        interactionId: "i-1",
        source: "api",
        idempotencyKey: "k-2",
        allowedRecipients: ["chat-9"],
      }),
    );
    const hide = setup({
      body: { hidden: false },
      params: { deviceId: "ig-1", interactionId: "i-1" },
    });
    await controller.hide(hide.req, hide.response);
    expect(resolve).toHaveBeenCalledWith(HideInstagramInteractionUseCase);
    expect(execute).toHaveBeenCalledWith("account-1", "ig-1", "i-1", false, [
      "chat-9",
    ]);
  });

  it("finds a message only on the devices the token reaches", async () => {
    const { req, response } = setup({ params: { id: "m-1" } });
    await controller.getMessage(req, response);
    expect(resolve).toHaveBeenCalledWith(GetInstagramMessageUseCase);
    const canUse = execute.mock.calls[0]![2] as (deviceId: string) => boolean;
    expect(canUse("ig-1")).toBe(true);
    expect(canUse("ig-3")).toBe(false);
  });
});
