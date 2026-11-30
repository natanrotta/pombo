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

  it.each<[string, () => unknown, unknown, object]>([
    [
      "send",
      () => controller.send,
      { phone: "5511", text: "oi" },
      { recipient: { phone: "5511" }, message: { type: "text", text: "oi" } },
    ],
    [
      "sendToChat",
      () => controller.sendToChat,
      { chatJid: "1@lid", text: "oi", quotedMessageId: "q" },
      {
        recipient: { chatJid: "1@lid" },
        message: { type: "text", text: "oi", quotedMessageId: "q" },
      },
    ],
    [
      "sendToGroup",
      () => controller.sendToGroup,
      { groupJid: "1@g.us", text: "oi" },
      {
        recipient: { chatJid: "1@g.us" },
        message: { type: "text", text: "oi" },
      },
    ],
    [
      "sendDocument",
      () => controller.sendDocument,
      { phone: "5511", document: "https://e.com", fileName: "a.pdf" },
      {
        recipient: { phone: "5511" },
        message: {
          type: "document",
          media: "https://e.com",
          fileName: "a.pdf",
        },
      },
    ],
    [
      "sendImage",
      () => controller.sendImage,
      { phone: "5511", image: "https://e.com", caption: "c" },
      {
        recipient: { phone: "5511" },
        message: { type: "image", media: "https://e.com", caption: "c" },
      },
    ],
  ])("%s → 202, as the dashboard", async (_name, action, body, expected) => {
    mockExecute.mockResolvedValue({ messageId: "m" });
    const { req, res, status, json } = mockReqRes(withKey(body));

    await (action() as (a: Request, b: Response) => Promise<unknown>).call(
      controller,
      req,
      res,
    );

    expect(mockExecute).toHaveBeenCalledWith({
      accountId: "acc-1",
      deviceId: "d1",
      idempotencyKey: "key-1",
      source: "dashboard",
      userId: "u-1",
      ...expected,
    });
    expect(status).toHaveBeenCalledWith(202);
    expect(json).toHaveBeenCalledWith({ ok: true, data: { messageId: "m" } });
  });

  it("refuses a send without an Idempotency-Key", async () => {
    const { req, res } = mockReqRes({ body: { phone: "5511", text: "oi" } });
    await expect(controller.send(req, res)).rejects.toMatchObject({
      code: ErrorCodes.BAD_REQUEST,
    });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it.each(["approve", "reject", "resend"] as const)(
    "%s records who decided",
    async (action) => {
      mockExecute.mockResolvedValue({});
      const { req, res, status } = mockReqRes({ params: { id: "m1" } });
      await controller[action](req, res);
      expect(mockExecute).toHaveBeenCalledWith({
        accountId: "acc-1",
        userId: "u-1",
        messageId: "m1",
        action,
      });
      expect(status).toHaveBeenCalledWith(200);
    },
  );

  it("the reads are scoped to the session's account", async () => {
    mockExecute.mockResolvedValue({});
    const { req, res } = mockReqRes({ params: { id: "m1" } });

    await controller.getStatus(req, res);
    expect(mockExecute).toHaveBeenLastCalledWith("acc-1", "m1");
    await controller.getQueueSummary(req, res);
    expect(mockExecute).toHaveBeenLastCalledWith("acc-1");
    await controller.listForReview(req, res);
    expect(mockExecute).toHaveBeenLastCalledWith("acc-1");
  });
});
