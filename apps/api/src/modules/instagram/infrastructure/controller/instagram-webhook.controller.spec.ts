import type { Request, Response } from "express";
import { UnauthorizedError } from "@shared/error";
import { InstagramWebhookController } from "./instagram-webhook.controller";

const verify = vi.fn();
const execute = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: {
    resolve: vi.fn((token: unknown) =>
      token === undefined ? {} : { verify, execute },
    ),
  },
}));
vi.mock("@core/http/middlewares/meta-webhook-body.middleware", () => ({
  refuseWebhook: (res: Response) => res.sendStatus(401),
}));

const response = () => {
  const res = {
    sendStatus: vi.fn().mockReturnThis(),
    status: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
  };
  return { res, response: res as unknown as Response };
};

describe("InstagramWebhookController", () => {
  const controller = new InstagramWebhookController();
  beforeEach(() => vi.clearAllMocks());

  it("answers Meta's challenge as plain text", async () => {
    verify.mockReturnValue(true);
    const { res, response: r } = response();
    const req = {
      query: {
        "hub.mode": "subscribe",
        "hub.verify_token": "t",
        "hub.challenge": "123",
      },
    } as unknown as Request;
    await controller.verify(req, r);
    expect(verify).toHaveBeenCalledWith("subscribe", "t");
    expect(res.type).toHaveBeenCalledWith("text/plain");
    expect(res.send).toHaveBeenCalledWith("123");
  });

  it("refuses a wrong token, or a challenge that is not text", async () => {
    verify.mockReturnValue(false);
    const wrong = response();
    await controller.verify(
      { query: { "hub.challenge": "1" } } as unknown as Request,
      wrong.response,
    );
    expect(wrong.res.sendStatus).toHaveBeenCalledWith(403);
    verify.mockReturnValue(true);
    const list = response();
    await controller.verify(
      { query: { "hub.challenge": ["1"] } } as unknown as Request,
      list.response,
    );
    expect(list.res.sendStatus).toHaveBeenCalledWith(403);
  });

  it("hands over the exact bytes and answers 200", async () => {
    execute.mockResolvedValue(undefined);
    const body = Buffer.from("{}");
    const { res, response: r } = response();
    const req = {
      body,
      header: () => "sha256=abc",
    } as unknown as Request;
    await controller.receive(req, r);
    expect(execute).toHaveBeenCalledWith(body, "sha256=abc");
    expect(res.sendStatus).toHaveBeenCalledWith(200);
  });

  it("refuses a bad signature without an error report", async () => {
    execute.mockRejectedValue(new UnauthorizedError("Invalid signature"));
    const { res, response: r } = response();
    await controller.receive(
      { body: {}, header: () => undefined } as unknown as Request,
      r,
    );
    expect(execute).toHaveBeenCalledWith(Buffer.alloc(0), undefined);
    expect(res.sendStatus).toHaveBeenCalledWith(401);
  });

  it("lets anything else reach the error handler", async () => {
    execute.mockRejectedValue(new Error("database down"));
    const { response: r } = response();
    await expect(
      controller.receive(
        { body: Buffer.from("{}"), header: () => "x" } as unknown as Request,
        r,
      ),
    ).rejects.toThrow("database down");
  });
});
