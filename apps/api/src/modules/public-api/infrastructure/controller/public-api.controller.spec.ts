import { Request, Response } from "express";
import {
  makeDevice,
  makeOfficialDevice,
} from "@modules/devices/test/device.factory";
import { PublicApiController } from "./public-api.controller";

const mockExecute = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => ({ execute: mockExecute })) },
}));

const access = {
  tokenId: "t1",
  accountId: "acc-1",
  scopes: ["read", "send"],
  deviceIds: ["d1"],
  allowedRecipients: ["5511999990000"],
  allowMediaUrls: false,
};

function mockReqRes(overrides: Partial<Request> = {}) {
  const req = {
    body: {},
    query: {},
    params: { deviceId: "d1" },
    header: () => undefined,
    apiAuth: access,
    ...overrides,
  } as unknown as Request;
  const json = vi.fn();
  const send = vi.fn();
  const on = vi.fn();
  const res = { json, send, on } as unknown as Response;
  const status = vi.fn().mockReturnValue(res);
  const set = vi.fn().mockReturnValue(res);
  Object.assign(res, { status, set });
  return { req, res, status, json, send, set, on };
}

describe("PublicApiController", () => {
  const controller = new PublicApiController();

  beforeEach(() => vi.clearAllMocks());

  it("listDevices shows only the token's devices, without their settings", async () => {
    mockExecute.mockResolvedValue([
      { id: "d1", name: "um", webhooks: { onSend: "https://x" } },
      { id: "d2", name: "dois" },
    ]);
    const { req, res, json } = mockReqRes();

    await controller.listDevices(req, res);

    expect(mockExecute).toHaveBeenCalledWith("acc-1");
    const { data } = json.mock.calls[0]![0] as { data: { id: string }[] };
    expect(data.map((device) => device.id)).toEqual(["d1"]);
    expect(data[0]).not.toHaveProperty("webhooks");
  });

  it("listDevices tells the types apart", async () => {
    const official = makeOfficialDevice({ id: "d1", status: "BLOCKED" });
    const unofficial = makeDevice({ id: "d2", status: "CONNECTED" });
    mockExecute.mockResolvedValue([official.toJSON(), unofficial.toJSON()]);
    const { req, res, json } = mockReqRes({
      apiAuth: { ...access, deviceIds: [] },
    } as Partial<Request>);

    await controller.listDevices(req, res);

    const { data } = json.mock.calls[0]![0] as { data: object[] };
    const common = {
      statusReason: null,
      createdAt: expect.any(String) as string,
    };
    expect(data).toEqual([
      {
        ...common,
        id: "d1",
        type: "WHATSAPP_OFFICIAL",
        name: official.name,
        identifier: "5511999990000",
        status: "BLOCKED",
      },
      {
        ...common,
        id: "d2",
        type: "WHATSAPP",
        name: unofficial.name,
        identifier: null,
        status: "CONNECTED",
        outreachPausedUntil: null,
        lastConnectedAt: null,
      },
    ]);
  });

  it.each(["listChats", "listMessages", "searchMessages"] as const)(
    "%s is scoped to the token's account",
    async (action) => {
      mockExecute.mockResolvedValue([]);
      const { req, res } = mockReqRes({ body: { limit: 5 } });
      await controller[action](req, res);
      expect(mockExecute).toHaveBeenCalledWith("acc-1", "d1", { limit: 5 });
    },
  );

  it("getUpdates stops waiting when the client leaves", async () => {
    mockExecute.mockResolvedValue({ events: [] });
    const { req, res, on } = mockReqRes({ query: { cursor: "1" } });
    await controller.getUpdates(req, res);

    const signal = mockExecute.mock.calls[0]![3] as AbortSignal;
    expect(mockExecute).toHaveBeenCalledWith(
      "acc-1",
      "d1",
      { cursor: "1" },
      signal,
    );
    expect(signal.aborted).toBe(false);
    (on.mock.calls[0]![1] as () => void)();
    expect(signal.aborted).toBe(true);
  });

  it("getMessageStatus respects the token's devices", async () => {
    mockExecute.mockResolvedValue({});
    const { req, res } = mockReqRes({ params: { id: "m1" } });
    await controller.getMessageStatus(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1", "m1", ["d1"]);
  });

  it("every kind of send carries the token's limits and its source", async () => {
    mockExecute.mockResolvedValue({ messageId: "m" });
    const phone = "5511999990000";
    for (const [action, body, expected] of [
      [
        controller.sendText,
        { phone, message: "oi" },
        { recipient: { phone }, message: { type: "text", text: "oi" } },
      ],
      [
        controller.sendToChat,
        { chatJid: "1@lid", message: "oi" },
        {
          recipient: { chatJid: "1@lid" },
          message: { type: "text", text: "oi", quotedMessageId: undefined },
        },
      ],
      [
        controller.sendAudio,
        { phone, audio: "https://e.com" },
        {
          recipient: { phone },
          message: expect.objectContaining({
            type: "audio",
            media: "https://e.com",
          }) as unknown,
        },
      ],
      [
        controller.sendVideo,
        { phone, video: "https://e.com" },
        {
          recipient: { phone },
          message: expect.objectContaining({ type: "video" }) as unknown,
        },
      ],
    ] as const) {
      const { req, res, status } = mockReqRes({
        body,
        header: (() => " my-key ") as unknown as Request["header"],
      });
      await action.call(controller, req, res);
      expect(mockExecute).toHaveBeenLastCalledWith({
        accountId: "acc-1",
        deviceId: "d1",
        idempotencyKey: "my-key",
        source: "api",
        allowedRecipients: ["5511999990000"],
        allowMediaUrls: false,
        ...expected,
      });
      expect(status).toHaveBeenCalledWith(202);
    }
  });

  it("creates an idempotency key when there is none", async () => {
    mockExecute.mockResolvedValue({});
    for (let i = 0; i < 2; i++) {
      const { req, res } = mockReqRes({ body: { phone: "1", message: "oi" } });
      await controller.sendText(req, res);
    }
    const [first, second] = mockExecute.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(first).toBeTruthy();
    expect(first).not.toBe(second);
  });

  it("downloadMedia escapes what a stranger wrote", async () => {
    mockExecute.mockResolvedValue({
      data: Buffer.from("x"),
      mimeType: "text/html",
      fileName: "á\r\nSet-Cookie: a=b",
    });
    const { req, res, set } = mockReqRes({
      params: { deviceId: "d1", messageId: "m1" },
    });
    await controller.downloadMedia(req, res);

    const headers = set.mock.calls[0]![0] as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/octet-stream");
    expect(headers["Content-Disposition"]).toBe("attachment");
    expect(Object.values(headers).join("")).not.toMatch(/[\r\n]/);
  });

  it("markRead passes the chat", async () => {
    mockExecute.mockResolvedValue({ read: 2 });
    const { req, res } = mockReqRes({ body: { chatJid: "1@lid" } });
    await controller.markRead(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1", "d1", "1@lid", [
      "5511999990000",
    ]);
  });

  it("fails closed without an authenticated token", async () => {
    const { req, res } = mockReqRes({ apiAuth: undefined });
    await expect(controller.listDevices(req, res)).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(mockExecute).not.toHaveBeenCalled();
  });
});
