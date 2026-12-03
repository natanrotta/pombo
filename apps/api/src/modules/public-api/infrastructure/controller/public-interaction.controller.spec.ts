import type { Request, Response } from "express";
import { PublicInteractionController } from "./public-interaction.controller";

const useCase = { execute: vi.fn() };

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => useCase) },
}));

const INTERACTION = "3f1c2f0e-0000-4000-8000-0000000000e1";

function mockReqRes(
  overrides: Partial<Request> = {},
  headers: Record<string, string> = {},
) {
  const req = {
    body: {},
    params: { deviceId: "ig-1", interactionId: INTERACTION },
    header: (name: string) => headers[name.toLowerCase()],
    apiAuth: {
      accountId: "acc-1",
      scopes: ["read", "send"],
      deviceIds: ["ig-1"],
      allowedRecipients: ["chat-1"],
    },
    ...overrides,
  } as unknown as Request;
  const json = vi.fn();
  const res = {
    json,
    locals: { device: { id: "ig-1", type: "INSTAGRAM" } },
  } as unknown as Response;
  const status = vi.fn().mockReturnValue(res);
  Object.assign(res, { status });
  return { req, res, status, json };
}

describe("PublicInteractionController", () => {
  const controller = new PublicInteractionController();

  beforeEach(() => {
    vi.clearAllMocks();
    useCase.execute.mockResolvedValue({});
  });

  it("lists only the interactions of the device in the path", async () => {
    const { req, res } = mockReqRes({
      body: { kind: "COMMENT", deviceId: "another" },
    });
    await controller.list(req, res);
    expect(useCase.execute).toHaveBeenCalledWith("acc-1", {
      kind: "COMMENT",
      deviceId: "ig-1",
    });
  });

  it("reads one interaction of the device", async () => {
    const { req, res } = mockReqRes();
    await controller.get(req, res);
    expect(useCase.execute).toHaveBeenCalledWith("acc-1", "ig-1", INTERACTION);
  });

  it("a reply needs a key, since a public answer cannot be undone", async () => {
    const body = { kind: "PUBLIC", text: "obrigado" };
    const without = mockReqRes({ body });
    await expect(controller.reply(without.req, without.res)).rejects.toThrow(
      "Idempotency-Key",
    );
    expect(useCase.execute).not.toHaveBeenCalled();

    const { req, res } = mockReqRes({ body }, { "idempotency-key": "k-1" });
    await controller.reply(req, res);
    expect(useCase.execute).toHaveBeenCalledWith({
      accountId: "acc-1",
      deviceId: "ig-1",
      interactionId: INTERACTION,
      reply: body,
      idempotencyKey: "k-1",
      source: "api",
      allowedRecipients: ["chat-1"],
    });
  });

  it("hides within the token's recipients", async () => {
    const { req, res } = mockReqRes({ body: { hidden: true } });
    await controller.hide(req, res);
    expect(useCase.execute).toHaveBeenCalledWith(
      "acc-1",
      "ig-1",
      INTERACTION,
      true,
      ["chat-1"],
    );
  });
});
