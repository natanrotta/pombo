import express, { NextFunction, Request, Response } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { AppError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const { handler } = vi.hoisted(() => ({
  handler: vi.fn((_req: unknown, res: { json: (body: object) => void }) =>
    res.json({ ok: true }),
  ),
}));

vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: { resolve: vi.fn(() => new Proxy({}, { get: () => handler })) },
}));

vi.mock("@core/http/middlewares", () => ({
  validateRequest: () => (_req: unknown, _res: unknown, next: () => void) =>
    next(),
  asyncHandler: (fn: unknown) => fn,
}));

vi.mock("@core/http/logger", () => ({ logger: { warn: vi.fn() } }));

// The guard reads the env on every request, so each case flips a mutable copy.
vi.mock("@core/config", async (importOriginal) => {
  const actual = (await importOriginal()) as { env: object };
  return { ...actual, env: { ...actual.env } };
});

import { env } from "@core/config";
import { devRoutes } from "./dev.routes";

describe("devRoutes local-only guard", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use("/api/dev", devRoutes);
    app.use(
      (err: AppError, _req: Request, res: Response, _next: NextFunction) =>
        res.status(err.statusCode).json({ code: err.code }),
    );
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/dev`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  beforeEach(() => {
    handler.mockClear();
  });

  const setEnv = (nodeEnv: string, quickLogin: boolean) =>
    Object.assign(env, {
      NODE_ENV: nodeEnv,
      DEV_QUICK_LOGIN_ENABLED: quickLogin,
    });

  const request = (path: string) =>
    fetch(`${baseUrl}${path}`, {
      method: path === "/impersonate" ? "POST" : "GET",
    });

  it.each([
    ["local", false],
    ["development", true],
    ["staging", true],
    ["production", true],
    ["production", false],
    ["test", true],
  ])(
    "hides both routes when NODE_ENV=%s and the flag is %s",
    async (nodeEnv, quickLogin) => {
      setEnv(nodeEnv, quickLogin);

      for (const path of ["/users", "/impersonate"]) {
        const response = await request(path);

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ code: ErrorCodes.NOT_FOUND });
      }
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it("answers only when NODE_ENV=local and the flag is on", async () => {
    setEnv("local", true);

    expect((await request("/users")).status).toBe(200);
    expect((await request("/impersonate")).status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("checks on every request, not once at boot", async () => {
    setEnv("local", true);
    await request("/users");
    setEnv("production", true);

    expect((await request("/users")).status).toBe(404);
  });
});
