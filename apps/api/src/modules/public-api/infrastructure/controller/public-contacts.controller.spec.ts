import type { Request, Response } from "express";
import { PublicContactsController } from "./public-contacts.controller";

const useCase = { execute: vi.fn() };

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => useCase) },
}));

function mockReqRes(body: unknown = {}, withToken = true) {
  const req = {
    body,
    ...(withToken
      ? {
          apiAuth: {
            accountId: "acc-1",
            scopes: ["contacts"],
            deviceIds: ["d"],
          },
        }
      : {}),
  } as unknown as Request;
  const json = vi.fn();
  const res = { json } as unknown as Response;
  const status = vi.fn().mockReturnValue(res);
  Object.assign(res, { status });
  return { req, res, status, json };
}

describe("PublicContactsController", () => {
  const controller = new PublicContactsController();

  beforeEach(() => {
    vi.clearAllMocks();
    useCase.execute.mockResolvedValue({ created: 1 });
  });

  it("imports into the token's account, as an API import", async () => {
    const { req, res, status, json } = mockReqRes({
      contacts: [{ email: "ana@x.com" }],
    });
    await controller.import(req, res);
    expect(useCase.execute).toHaveBeenCalledWith({
      accountId: "acc-1",
      rows: [{ email: "ana@x.com" }],
      source: "API",
    });
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ ok: true, data: { created: 1 } });
  });

  it("lists and tags in the token's account, never one from the body", async () => {
    const { req, res } = mockReqRes({ search: "ana", accountId: "other" });
    await controller.list(req, res);
    expect(useCase.execute).toHaveBeenCalledWith({
      search: "ana",
      accountId: "acc-1",
    });

    const tag = mockReqRes({ contactIds: ["c"], action: "addTag", tagId: "t" });
    await controller.tag(tag.req, tag.res);
    expect(useCase.execute).toHaveBeenLastCalledWith({
      contactIds: ["c"],
      action: "addTag",
      tagId: "t",
      accountId: "acc-1",
    });
  });

  it("lists the account's tags", async () => {
    const { req, res } = mockReqRes();
    await controller.listTags(req, res);
    expect(useCase.execute).toHaveBeenCalledWith("acc-1");
  });

  it("refuses a request without a token", async () => {
    const { req, res } = mockReqRes({}, false);
    await expect(controller.listTags(req, res)).rejects.toMatchObject({
      statusCode: 401,
    });
  });
});
