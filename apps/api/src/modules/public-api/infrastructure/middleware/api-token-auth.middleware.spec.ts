import express, { NextFunction, Request, Response } from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { container } from "tsyringe";
import type { ApiTokenScope } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { RevokeApiTokenUseCase } from "@modules/account/application/use-case/api-token";
import { makeApiTokenData } from "@modules/account/test/api-token.factory";
import { InMemoryApiTokenRepository } from "@modules/account/test/in-memory-api-token.repository";
import {
  apiTokenCacheKey,
  hashApiToken,
} from "@modules/account/application/service/api-token.generator";
import { ApiUsageRecorder } from "@modules/account/application/service/api-usage-recorder";
import { InMemoryApiUsageRepository } from "@modules/account/test/in-memory-api-usage.repository";
import { mockAppConfig, mockLoggerProvider } from "@test/mocks";
import { InMemoryCacheProvider } from "@test/mocks/in-memory-cache.provider";
import type { AppError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { McpController } from "../controller/mcp.controller";
import { createWhatsAppMcpHandler } from "../provider/mcp-handler";
import {
  apiTokenAuthMiddleware,
  requireAccess,
  requireApiScope,
} from "./api-token-auth.middleware";

const TOKEN = "pgo_secret";

describe("apiTokenAuthMiddleware", () => {
  let tokens: InMemoryApiTokenRepository;
  let usage: InMemoryApiUsageRepository;
  let recorder: ApiUsageRecorder;
  let cache: InMemoryCacheProvider;
  let tokenId: string;

  const run = async (authorization?: string) => {
    const req = { headers: { authorization } } as Request;
    const next = vi.fn();
    await apiTokenAuthMiddleware()(req, {} as Response, next);
    return { req, error: next.mock.calls[0]?.[0] as unknown, next };
  };

  beforeEach(async () => {
    tokens = new InMemoryApiTokenRepository();
    usage = new InMemoryApiUsageRepository();
    cache = new InMemoryCacheProvider();
    container.registerInstance(DI_TOKENS.CacheProvider, cache);
    container.registerInstance(DI_TOKENS.ApiTokenRepository, tokens);
    recorder = new ApiUsageRecorder(usage, mockLoggerProvider());
    container.registerInstance(DI_TOKENS.ApiUsageRecorder, recorder);
    container.registerInstance(DI_TOKENS.AppConfig, mockAppConfig());
    container.registerInstance(DI_TOKENS.LoggerProvider, mockLoggerProvider());
    ({ id: tokenId } = await tokens.create(
      makeApiTokenData({
        deviceIds: ["d1"],
        allowedRecipients: ["5511"],
        tokenHash: hashApiToken(TOKEN),
      }),
    ));
  });
  afterEach(() => container.clearInstances());

  it.each([undefined, "", "Bearer", "Bearer ", "Basic abc", `${TOKEN}`])(
    "401 API_TOKEN_MISSING for %j",
    async (header) => {
      const { req, error } = await run(header);
      expect(error).toMatchObject({ code: ErrorCodes.API_TOKEN_MISSING });
      expect(req.apiAuth).toBeUndefined();
    },
  );

  it("an unknown and a revoked token look the same", async () => {
    const unknown = await run("Bearer pgo_unknown");
    await tokens.revoke("a", tokenId);
    const revoked = await run(`Bearer ${TOKEN}`);
    for (const { req, error } of [unknown, revoked]) {
      expect(error).toMatchObject({
        code: ErrorCodes.API_TOKEN_INVALID,
        statusCode: 401,
      });
      expect(req.apiAuth).toBeUndefined();
    }
  });

  it("gives the request every limit, from the database and from the cache", async () => {
    const find = vi.spyOn(tokens, "findActiveByHash");
    const expected = {
      tokenId,
      accountId: "a",
      scopes: ["read"],
      deviceIds: ["d1"],
      allowedRecipients: ["5511"],
      recipientRule: "anyone",
      allowMediaUrls: false,
    };
    expect((await run(`Bearer ${TOKEN}`)).req.apiAuth).toEqual(expected);
    expect((await run(`Bearer ${TOKEN}`)).req.apiAuth).toEqual(expected);
    expect(find).toHaveBeenCalledTimes(2); // both by the first request
    expect(tokens.touched).toEqual([tokenId]);
  });

  it("counts each authenticated request for the account, and nothing else", async () => {
    const add = vi.spyOn(usage, "addInternal");
    await run(`Bearer ${TOKEN}`);
    await run(`Bearer ${TOKEN}`); // from the cache
    await run("Bearer pgo_unknown");
    await run();
    // Nothing is written per request: only the flush writes.
    expect(add).not.toHaveBeenCalled();
    await recorder.flush();
    expect(add).toHaveBeenCalledTimes(1);
    expect(await usage.hourly("a", new Date(Date.now() - 3600_000))).toEqual([
      expect.objectContaining({ count: 2 }),
    ]);
  });

  it("never trusts a cached access without a recipient rule: it reads the token again", async () => {
    const { access } = (await tokens.findActiveByHash(hashApiToken(TOKEN)))!;
    // As a cache entry written before the rule existed.
    const old: Partial<typeof access> = { ...access };
    delete old.recipientRule;
    await cache.set(apiTokenCacheKey(hashApiToken(TOKEN)), JSON.stringify(old));
    const find = vi.spyOn(tokens, "findActiveByHash");

    const { req } = await run(`Bearer ${TOKEN}`);

    expect(find).toHaveBeenCalled();
    expect(req.apiAuth?.recipientRule).toBe("anyone");
    // And the entry is replaced by a complete one.
    expect(
      await cache.get<{ recipientRule?: string }>(
        apiTokenCacheKey(hashApiToken(TOKEN)),
      ),
    ).toMatchObject({ recipientRule: "anyone" });
  });

  it("works with the cache down, and when the stamp or the count fails", async () => {
    vi.spyOn(cache, "get").mockRejectedValue(new Error("redis down"));
    vi.spyOn(cache, "set").mockRejectedValue(new Error("redis down"));
    vi.spyOn(tokens, "touchLastUsed").mockRejectedValue(new Error("db busy"));
    vi.spyOn(usage, "addInternal").mockRejectedValue(new Error("db busy"));
    const { req, error } = await run(`Bearer ${TOKEN}`);
    expect(error).toBeUndefined();
    expect(req.apiAuth?.tokenId).toBe(tokenId);
    await expect(recorder.flush()).resolves.toBeUndefined();
  });

  it("a token revoked while it is being cached does not stay there", async () => {
    const set = cache.set.bind(cache);
    vi.spyOn(cache, "set").mockImplementation(async (...args) => {
      // Revoking evicts first; the entry would then be written back.
      await tokens.revoke("a", tokenId);
      return set(...args);
    });
    const first = await run(`Bearer ${TOKEN}`);
    const second = await run(`Bearer ${TOKEN}`);
    for (const { req, error } of [first, second]) {
      expect(error).toMatchObject({ code: ErrorCodes.API_TOKEN_INVALID });
      expect(req.apiAuth).toBeUndefined();
    }
  });

  it("never puts the clear token in the cache", async () => {
    const set = vi.spyOn(cache, "set");
    await run(`Bearer ${TOKEN}`);
    expect(JSON.stringify(set.mock.calls)).not.toContain(TOKEN);
  });

  describe("revoking, over HTTP on REST and MCP", () => {
    let server: Server;
    let base: string;

    beforeEach(async () => {
      const logger = mockLoggerProvider();
      const mcp = new McpController(createWhatsAppMcpHandler(logger));
      const app = express();
      app.use(express.json());
      app.get("/api/v1/ping", apiTokenAuthMiddleware(), (_req, res) => {
        res.json({ ok: true });
      });
      app.post("/api/mcp", apiTokenAuthMiddleware(), (req, res, next) => {
        mcp.handle(req, res).catch(next);
      });
      app.use(
        (err: AppError, _req: Request, res: Response, _next: NextFunction) =>
          res.status(err.statusCode ?? 500).json({ code: err.code }),
      );
      await new Promise<void>((resolve) => {
        server = app.listen(0, "127.0.0.1", () => resolve());
      });
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterEach(() => new Promise((resolve) => server.close(resolve)));

    const rest = () =>
      fetch(`${base}/api/v1/ping`, {
        headers: { authorization: `Bearer ${TOKEN}` },
      });
    const mcp = () =>
      fetch(`${base}/api/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${TOKEN}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          "mcp-protocol-version": "2025-11-25",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });

    it("stops the token on the very next request, cached or not", async () => {
      // Both answer, and the access is now in the cache.
      expect((await rest()).status).toBe(200);
      const listed = await mcp();
      expect(listed.status).toBe(200);
      expect(await listed.text()).toContain("whatsapp_");
      expect(
        await cache.get(apiTokenCacheKey(hashApiToken(TOKEN))),
      ).toMatchObject({ tokenId });

      await new RevokeApiTokenUseCase(
        tokens,
        cache,
        mockLoggerProvider(),
      ).execute({ accountId: "a", userId: "u", tokenId });

      for (const response of [await rest(), await mcp()]) {
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
          code: ErrorCodes.API_TOKEN_INVALID,
        });
      }
    });
  });
});

describe("requireApiScope", () => {
  const run = (
    scope: ApiTokenScope,
    params: Record<string, string> = {},
    authenticated = true,
  ): unknown => {
    const req = {
      params,
      ...(authenticated
        ? {
            apiAuth: {
              tokenId: "t",
              accountId: "a",
              scopes: ["read"],
              deviceIds: ["d1"],
              allowedRecipients: [],
              recipientRule: "anyone",
              allowMediaUrls: false,
            },
          }
        : {}),
    } as unknown as Request;
    const next = vi.fn();
    requireApiScope(scope)(req, {} as Response, next);
    return next.mock.calls[0]?.[0];
  };

  it("lets through what the token may do", () => {
    expect(run("read")).toBeUndefined();
    expect(run("read", { deviceId: "d1" })).toBeUndefined();
  });

  it("refuses a missing scope", () => {
    expect(run("send", { deviceId: "d1" })).toMatchObject({
      code: ErrorCodes.API_TOKEN_SCOPE_REQUIRED,
      statusCode: 403,
    });
  });

  it("hides a device out of reach", () => {
    expect(run("read", { deviceId: "d2" })).toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
      statusCode: 404,
    });
  });

  it("fails closed when the request was never authenticated", () => {
    expect(run("read", {}, false)).toMatchObject({ statusCode: 401 });
    expect(() => requireAccess({} as Request)).toThrow();
  });
});
