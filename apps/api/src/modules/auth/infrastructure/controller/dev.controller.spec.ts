import { Request, Response } from "express";
import { DevController } from "./dev.controller";
import {
  setAccessTokenCookie,
  setAuthCookies,
} from "@core/http/helpers/auth-cookies";

const mockExecute = vi.fn();

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => ({ execute: mockExecute })) },
}));

vi.mock("@core/http/helpers/auth-cookies", () => ({
  setAuthCookies: vi.fn(),
  setAccessTokenCookie: vi.fn(),
}));

vi.mock("@core/http/logger", () => ({ logger: { warn: vi.fn() } }));

function mockRes() {
  const json = vi.fn();
  const res = {
    status: vi.fn().mockReturnValue({ json }),
  } as unknown as Response;
  return { res, json };
}

describe("DevController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists the users in the standard envelope", async () => {
    mockExecute.mockResolvedValue([{ id: "user-1" }]);
    const { res, json } = mockRes();

    await new DevController().listUsers({} as Request, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ ok: true, data: [{ id: "user-1" }] });
  });

  it("sets the session cookies and keeps the refresh token out of the body", async () => {
    mockExecute.mockResolvedValue({
      user: { id: "user-1" },
      token: "access-token",
      refreshToken: "refresh-secret",
    });
    const { res, json } = mockRes();

    await new DevController().impersonate(
      { body: { userId: "user-1" } } as Request,
      res,
    );

    expect(mockExecute).toHaveBeenCalledWith("user-1");
    expect(setAuthCookies).toHaveBeenCalledWith(
      res,
      "refresh-secret",
      expect.any(String),
    );
    expect(setAccessTokenCookie).toHaveBeenCalledWith(res, "access-token");
    expect(json).toHaveBeenCalledWith({
      ok: true,
      data: {
        user: { id: "user-1" },
        token: "access-token",
        csrfToken: expect.any(String),
      },
    });
    expect(JSON.stringify(json.mock.calls)).not.toContain("refresh-secret");
  });
});
