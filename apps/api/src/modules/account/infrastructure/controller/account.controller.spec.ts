import { Request, Response } from "express";
import { AccountController } from "./account.controller";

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

describe("AccountController", () => {
  const controller = new AccountController();

  beforeEach(() => vi.clearAllMocks());

  it("listApiTokens → 200", async () => {
    mockExecute.mockResolvedValue([]);
    const { req, res, json } = mockReqRes();
    await controller.listApiTokens(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1");
    expect(json).toHaveBeenCalledWith({ ok: true, data: [] });
  });

  it("createApiToken → 201, always for the session's account", async () => {
    mockExecute.mockResolvedValue({ token: "pgo_x" });
    const { req, res, status } = mockReqRes({
      body: { name: "t", accountId: "someone-else", userId: "x" },
    });
    await controller.createApiToken(req, res);
    expect(mockExecute).toHaveBeenCalledWith({
      name: "t",
      accountId: "acc-1",
      userId: "u-1",
    });
    expect(status).toHaveBeenCalledWith(201);
  });

  it("revokeApiToken → 204", async () => {
    mockExecute.mockResolvedValue(undefined);
    const { req, res, status } = mockReqRes({ params: { id: "t1" } });
    await controller.revokeApiToken(req, res);
    expect(mockExecute).toHaveBeenCalledWith({
      accountId: "acc-1",
      userId: "u-1",
      tokenId: "t1",
    });
    expect(status).toHaveBeenCalledWith(204);
  });

  it("getApiUsage → 200, for the session's account", async () => {
    const usage = { requests24h: 3, hourly: [3] };
    mockExecute.mockResolvedValue(usage);
    const { req, res, json } = mockReqRes();
    await controller.getApiUsage(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1");
    expect(json).toHaveBeenCalledWith({ ok: true, data: usage });
  });
});
