import { Request, Response } from "express";
import { container } from "tsyringe";
import type { ApiTokenScope } from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { hashApiToken } from "@modules/account/application/service/api-token.generator";
import { makeApiTokenData } from "@modules/account/test/api-token.factory";
import { InMemoryApiTokenRepository } from "@modules/account/test/in-memory-api-token.repository";
import { mockAppConfig, mockLoggerProvider } from "@test/mocks";
import { InMemoryCacheProvider } from "@test/mocks/in-memory-cache.provider";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  apiTokenAuthMiddleware,
  requireAccess,
  requireApiScope,
} from "./api-token-auth.middleware";

const TOKEN = "pgo_secret";

describe("apiTokenAuthMiddleware", () => {
  let tokens: InMemoryApiTokenRepository;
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
    cache = new InMemoryCacheProvider();
    container.registerInstance(DI_TOKENS.CacheProvider, cache);
    container.registerInstance(DI_TOKENS.ApiTokenRepository, tokens);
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
      allowMediaUrls: false,
    };
    expect((await run(`Bearer ${TOKEN}`)).req.apiAuth).toEqual(expected);
    expect((await run(`Bearer ${TOKEN}`)).req.apiAuth).toEqual(expected);
    expect(find).toHaveBeenCalledTimes(2); // both by the first request
    expect(tokens.touched).toEqual([tokenId]);
  });

  it("works with the cache down, and when the last-used stamp fails", async () => {
    vi.spyOn(cache, "get").mockRejectedValue(new Error("redis down"));
    vi.spyOn(cache, "set").mockRejectedValue(new Error("redis down"));
    vi.spyOn(tokens, "touchLastUsed").mockRejectedValue(new Error("db busy"));
    const { req, error } = await run(`Bearer ${TOKEN}`);
    expect(error).toBeUndefined();
    expect(req.apiAuth?.tokenId).toBe(tokenId);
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
