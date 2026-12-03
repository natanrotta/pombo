import { Request, Response } from "express";
import { ConversationController } from "./conversation.controller";

const mockExecute = vi.fn();
const mockByMessage = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: {
    resolve: vi.fn(() => ({ execute: mockExecute, byMessage: mockByMessage })),
  },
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

describe("ConversationController", () => {
  const controller = new ConversationController();

  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["listChats", []],
    ["searchMessages", []],
    ["listMessages", ["d1"]],
  ] as const)(
    "%s is scoped to the session's account",
    async (action, params) => {
      mockExecute.mockResolvedValue([]);
      const body = { limit: 10 };
      const { req, res, json } = mockReqRes({ body });

      await controller[action](req, res);

      expect(mockExecute).toHaveBeenCalledWith("acc-1", ...params, body);
      expect(json).toHaveBeenCalledWith({ ok: true, data: [] });
    },
  );

  it("summary reads only the session's account", async () => {
    mockExecute.mockResolvedValue({ unreadChats: 2 });
    const { req, res, json } = mockReqRes();
    await controller.summary(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1");
    expect(json).toHaveBeenCalledWith({ ok: true, data: { unreadChats: 2 } });
  });

  it("markRead passes the chat", async () => {
    mockExecute.mockResolvedValue({ read: 1 });
    const { req, res } = mockReqRes({ body: { chatJid: "1@lid" } });
    await controller.markRead(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1", "d1", "1@lid");
  });

  it("a file is always an opaque download, whatever it claims to be", async () => {
    const { Readable } = await import("node:stream");
    const pipe = vi.fn();
    const body = Object.assign(Readable.from(["<script>"]), { pipe });
    mockByMessage.mockResolvedValue({
      kind: "file",
      body,
      mimeType: "image/jpeg",
      fileName: 'x".html\r\nSet-Cookie: a=b',
    });
    const { req, res } = mockReqRes({
      params: { id: "d1", messageId: "m1" },
    });

    await controller.downloadMedia(req, res);

    expect(mockByMessage).toHaveBeenCalledWith("acc-1", "d1", "m1");
    const headers = vi.mocked(res.set).mock.calls[0]![0] as unknown as Record<
      string,
      string
    >;
    expect(headers["Content-Type"]).toBe("application/octet-stream");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Content-Disposition"]).toMatch(
      /^attachment; filename\*=UTF-8''[^"\r\n]+$/,
    );
    expect(pipe).toHaveBeenCalledWith(res);
  });

  it("reacts from the dashboard, as 202", async () => {
    mockExecute.mockResolvedValue({ messageId: "r-1", status: "PENDING" });
    const { req, res, status, json } = mockReqRes({
      params: { id: "d1", messageId: "m-1" },
      body: { emoji: "👍" },
      header: ((name: string) =>
        name === "idempotency-key" ? "key-1" : undefined) as Request["header"],
    });
    await controller.react(req, res);
    expect(mockExecute).toHaveBeenCalledWith({
      accountId: "acc-1",
      deviceId: "d1",
      messageId: "m-1",
      emoji: "👍",
      idempotencyKey: "key-1",
      source: "dashboard",
      allowedRecipients: [],
      recipientRule: "anyone",
    });
    expect(status).toHaveBeenCalledWith(202);
    expect(json).toHaveBeenCalledWith({
      ok: true,
      data: {
        messageId: "r-1",
        status: "PENDING",
        chatId: null,
        recipient: null,
      },
    });
  });

  it("deletes for me as 204, and queues a delete for everyone as 202", async () => {
    mockExecute.mockResolvedValueOnce(null);
    const forMe = mockReqRes({
      params: { id: "d1", messageId: "m-1" },
      query: { for: "me" },
    });
    await controller.deleteMessage(forMe.req, forMe.res);
    expect(mockExecute).toHaveBeenCalledWith({
      accountId: "acc-1",
      deviceId: "d1",
      messageId: "m-1",
      scope: "me",
      recipientRule: "anyone",
      source: "dashboard",
      idempotencyKey: expect.any(String),
    });
    expect(forMe.status).toHaveBeenCalledWith(204);

    mockExecute.mockResolvedValueOnce({ messageId: "s-1", status: "PENDING" });
    const forEveryone = mockReqRes({
      params: { id: "d1", messageId: "m-1" },
      query: { for: "everyone" },
    });
    await controller.deleteMessage(forEveryone.req, forEveryone.res);
    expect(forEveryone.status).toHaveBeenCalledWith(202);
  });
});
