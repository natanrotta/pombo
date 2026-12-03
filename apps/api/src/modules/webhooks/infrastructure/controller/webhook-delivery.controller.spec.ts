import { Request, Response } from "express";
import { WebhookDeliveryController } from "./webhook-delivery.controller";

const mockExecute = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => ({ execute: mockExecute })) },
}));

function mockReqRes(overrides: Partial<Request> = {}) {
  const req = {
    body: {},
    params: { id: "d1" },
    auth: { userId: "u-1", accountId: "acc-1", language: "pt-BR" },
    ...overrides,
  } as unknown as Request;
  const json = vi.fn();
  const send = vi.fn();
  const status = vi.fn().mockReturnValue({ json, send });
  const res = { status, json, send } as unknown as Response;
  return { req, res, status, json, send };
}

describe("WebhookDeliveryController", () => {
  const controller = new WebhookDeliveryController();

  beforeEach(() => vi.clearAllMocks());

  it("listDead → 200", async () => {
    mockExecute.mockResolvedValue([]);
    const { req, res, json } = mockReqRes();
    await controller.listDead(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1", "d1");
    expect(json).toHaveBeenCalledWith({ ok: true, data: [] });
  });

  it("resend → 202, because it is only queued", async () => {
    mockExecute.mockResolvedValue(undefined);
    const { req, res, status } = mockReqRes({
      params: { id: "d1", deliveryId: "w1" },
    });
    await controller.resend(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1", "d1", "w1");
    expect(status).toHaveBeenCalledWith(202);
  });

  it("test → 200 with what the receiver answered", async () => {
    const result = {
      delivered: true,
      statusCode: 200,
      error: null,
      latencyMs: 12,
    };
    mockExecute.mockResolvedValue(result);
    const { req, res, status, json } = mockReqRes({
      body: { hook: "onReceive" },
    });
    await controller.test(req, res);
    expect(mockExecute).toHaveBeenCalledWith(
      "acc-1",
      "d1",
      { hook: "onReceive" },
      "u-1",
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ ok: true, data: result });
  });
});
