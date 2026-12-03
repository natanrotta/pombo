import { Request, Response } from "express";
import { HistorySyncController } from "./history-sync.controller";

const mockExecute = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: {
    resolve: vi.fn(() => ({ execute: mockExecute })),
  },
}));

function mockReqRes(overrides: Partial<Request> = {}) {
  const req = {
    body: {},
    params: {},
    query: {},
    auth: { userId: "u-1", accountId: "acc-1", language: "pt-BR" },
    ...overrides,
  } as unknown as Request;
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const res = { status, json } as unknown as Response;
  return { req, res, status, json };
}

describe("HistorySyncController", () => {
  const controller = new HistorySyncController();
  const sync = { id: "s-1", status: "QUEUED" };

  beforeEach(() => vi.clearAllMocks());

  it("start → 202 with the import, scoped by the session's account", async () => {
    mockExecute.mockResolvedValue(sync);
    const { req, res, status, json } = mockReqRes({
      params: { id: "d-1" },
    } as Partial<Request>);
    await controller.start(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1", "d-1");
    expect(status).toHaveBeenCalledWith(202);
    expect(json).toHaveBeenCalledWith({ ok: true, data: sync });
  });

  it("list → 200 with the validated query", async () => {
    mockExecute.mockResolvedValue([sync]);
    const { req, res, status, json } = mockReqRes({
      query: { active: true },
    } as unknown as Partial<Request>);
    await controller.list(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1", { active: true });
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ ok: true, data: [sync] });
  });

  it("cancel → 200 with the import as it is now", async () => {
    mockExecute.mockResolvedValue({ ...sync, status: "CANCELED" });
    const { req, res, status, json } = mockReqRes({
      params: { id: "s-1" },
    } as Partial<Request>);
    await controller.cancel(req, res);
    expect(mockExecute).toHaveBeenCalledWith("acc-1", "s-1");
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({
      ok: true,
      data: { ...sync, status: "CANCELED" },
    });
  });
});
