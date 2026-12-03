import type { Request, Response } from "express";
import { PublicMediaController } from "./public-media.controller";

const useCase = { execute: vi.fn() };

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => useCase) },
}));

function mockReqRes(headers: Record<string, string>) {
  const req = {
    header: (name: string) => headers[name.toLowerCase()],
    apiAuth: { accountId: "acc-1", scopes: ["send"], deviceIds: [] },
  } as unknown as Request;
  const json = vi.fn();
  const res = { json } as unknown as Response;
  const status = vi.fn().mockReturnValue(res);
  Object.assign(res, { status });
  return { req, res, status, json };
}

describe("PublicMediaController", () => {
  const controller = new PublicMediaController();

  beforeEach(() => vi.clearAllMocks());

  it("keeps the body as the account's upload, as 201", async () => {
    useCase.execute.mockResolvedValue({ id: "u-1" });
    const { req, res, status, json } = mockReqRes({
      "content-type": "application/pdf",
      "content-length": "2048",
      "x-file-name": "rela%C3%A7%C3%A3o.pdf",
    });

    await controller.upload(req, res);

    expect(useCase.execute).toHaveBeenCalledWith("acc-1", {
      body: req,
      contentType: "application/pdf",
      fileName: "relação.pdf",
      sizeBytes: 2048,
    });
    expect(status).toHaveBeenCalledWith(201);
    expect(json).toHaveBeenCalledWith({ ok: true, data: { id: "u-1" } });
  });

  it("a file sent without a name has none", async () => {
    useCase.execute.mockResolvedValue({ id: "u-1" });
    const { req, res } = mockReqRes({
      "content-type": "image/png",
      "content-length": "10",
    });
    await controller.upload(req, res);
    expect(useCase.execute).toHaveBeenCalledWith(
      "acc-1",
      expect.objectContaining({ fileName: null }),
    );
  });
});
