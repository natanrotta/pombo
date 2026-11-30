import type { Request, Response } from "express";
import { UnauthorizedError } from "@shared/error";
import { OfficialWebhookController } from "./official-webhook.controller";

const execute = vi.fn();
const verify = vi.fn();
const warn = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => ({ execute, verify, warn })) },
}));

function setup(parts: { query?: object; body?: unknown; signature?: string }) {
  const req = {
    query: parts.query ?? {},
    body: parts.body,
    header: (name: string) =>
      name === "x-hub-signature-256" ? parts.signature : undefined,
  } as unknown as Request;
  const res = {
    status: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    sendStatus: vi.fn().mockReturnThis(),
  };
  return { req, res, response: res as unknown as Response };
}

describe("OfficialWebhookController", () => {
  const controller = new OfficialWebhookController();

  beforeEach(() => {
    execute.mockReset().mockResolvedValue(undefined);
    verify.mockReset().mockReturnValue(true);
  });

  describe("verify", () => {
    const query = {
      "hub.mode": "subscribe",
      "hub.verify_token": "verify-token",
      "hub.challenge": "<b>1158201444</b>",
    };

    it("gives the text back, only as text", async () => {
      const { req, res, response } = setup({ query });
      await controller.verify(req, response);

      expect(verify).toHaveBeenCalledWith("subscribe", "verify-token");
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.type).toHaveBeenCalledWith("text/plain");
      expect(res.send).toHaveBeenCalledWith("<b>1158201444</b>");
    });

    it("is forbidden to anybody else", async () => {
      verify.mockReturnValue(false);
      const { req, res, response } = setup({ query });
      await controller.verify(req, response);
      expect(res.sendStatus).toHaveBeenCalledWith(403);
      expect(res.send).not.toHaveBeenCalled();
    });

    it.each([undefined, ["a", "b"], { a: "b" }])(
      "and without one text to give back: %j",
      async (challenge) => {
        const { req, res, response } = setup({
          query: { ...query, "hub.challenge": challenge },
        });
        await controller.verify(req, response);
        expect(res.sendStatus).toHaveBeenCalledWith(403);
        expect(res.send).not.toHaveBeenCalled();
      },
    );
  });

  describe("receive", () => {
    it("passes on the bytes as they arrived", async () => {
      const body = Buffer.from('{ "a": 1 }');
      const { req, res, response } = setup({ body, signature: "sha256=x" });
      await controller.receive(req, response);

      expect(execute).toHaveBeenCalledExactlyOnceWith(body, "sha256=x");
      expect(execute.mock.calls[0]![0]).toBe(body);
      expect(res.sendStatus).toHaveBeenCalledWith(200);
    });

    it.each([undefined, {}, { a: 1 }])(
      "never passes on what is not bytes: %j",
      async (body) => {
        const { req, response } = setup({ body });
        await controller.receive(req, response);
        expect(execute).toHaveBeenCalledWith(Buffer.alloc(0), undefined);
      },
    );

    it("refuses what is not Meta's, with one warning and no report", async () => {
      execute.mockRejectedValue(new UnauthorizedError());
      for (let i = 0; i < 3; i++) {
        const { req, res, response } = setup({ body: Buffer.from("{}") });
        await controller.receive(req, response);
        expect(res.sendStatus).toHaveBeenCalledExactlyOnceWith(401);
      }
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it("says nothing is fine when it is not", async () => {
      const error = new Error("no database");
      execute.mockRejectedValue(error);
      const { req, res, response } = setup({ body: Buffer.from("{}") });
      await expect(controller.receive(req, response)).rejects.toBe(error);
      expect(res.sendStatus).not.toHaveBeenCalled();
    });
  });
});
