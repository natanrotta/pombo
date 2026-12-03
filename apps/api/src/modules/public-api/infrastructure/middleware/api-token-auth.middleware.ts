import { Request, Response, NextFunction } from "express";
import { container } from "tsyringe";
import {
  API_TOKEN_RECIPIENT_RULES,
  type ApiTokenScope,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import {
  apiTokenCacheKey,
  hashApiToken,
} from "@modules/account/application/service/api-token.generator";
import {
  type ApiAccess,
  canUseDevice,
} from "@modules/account/domain/entity/api-token.entity";
import type { IApiTokenRepository } from "@modules/account/domain/repository/api-token-repository.interface";
import type { ApiUsageRecorder } from "@modules/account/application/service/api-usage-recorder";
import type { AppConfig } from "@shared/provider/app-config.interface";
import type { ICacheProvider } from "@shared/provider/cache-provider.interface";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/**
 * Auth guard of `/api/v1` and `/api/mcp`. Resolves `Authorization: Bearer pgo_…`
 * to what the token may do, in `req.apiAuth`:
 *
 *  - no Bearer header        → 401 API_TOKEN_MISSING
 *  - unknown OR revoked token → 401 API_TOKEN_INVALID (indistinguishable)
 *
 * The result is cached in Redis by the token's hash. Revoking evicts it; if that
 * eviction fails, `CACHE_API_TOKEN_TTL_SECONDS` bounds how long the token
 * survives. `last_used_at` is written only on a miss, so it lags by that much.
 *
 * Every authenticated request adds one to the account's count of the hour (the
 * API screen's "requests in 24 h"), in memory: `ApiUsageRecorder` writes it.
 */
export function apiTokenAuthMiddleware() {
  const cache = container.resolve<ICacheProvider>(DI_TOKENS.CacheProvider);
  const repository = container.resolve<IApiTokenRepository>(
    DI_TOKENS.ApiTokenRepository,
  );
  const config = container.resolve<AppConfig>(DI_TOKENS.AppConfig);
  const logger = container.resolve<ILoggerProvider>(DI_TOKENS.LoggerProvider);
  const usage = container.resolve<ApiUsageRecorder>(DI_TOKENS.ApiUsageRecorder);

  const authenticate = async (tokenHash: string): Promise<ApiAccess> => {
    const key = apiTokenCacheKey(tokenHash);
    // Every cache error counts as a miss.
    const cached = await cache.get<ApiAccess>(key).catch(() => null);
    // An entry written before a limit existed is read again, never taken
    // as "no limit".
    if (cached && isComplete(cached)) return cached;

    const token = await repository.findActiveByHash(tokenHash);
    if (!token) throw invalidToken();
    await cache
      .set(
        key,
        JSON.stringify(token.access),
        config.CACHE_API_TOKEN_TTL_SECONDS,
      )
      .catch(() => {});
    // A revoke may have evicted the entry just before it was written above.
    // Checking again after the write leaves no order where it survives.
    if (!(await repository.findActiveByHash(tokenHash))) {
      await cache.delete(key).catch(() => {});
      throw invalidToken();
    }
    // Never delays or fails the request.
    void repository.touchLastUsed(token.id).catch((error: unknown) => {
      logger.warn(
        {
          tokenId: token.id,
          message: error instanceof Error ? error.message : String(error),
        },
        "api token last-used stamp failed",
      );
    });
    return token.access;
  };

  return async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const [, token] = /^Bearer +(\S+)\s*$/.exec(
        req.headers.authorization ?? "",
      ) ?? [undefined, undefined];
      if (!token) {
        throw new UnauthorizedError(
          "Missing API token",
          undefined,
          ErrorCodes.API_TOKEN_MISSING,
        );
      }
      req.apiAuth = await authenticate(hashApiToken(token));
      // In memory: written in bulk by the `api-usage` job.
      usage.record(req.apiAuth.accountId);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Every limit that a cached access must carry to be trusted. */
const isComplete = (access: ApiAccess): boolean =>
  (API_TOKEN_RECIPIENT_RULES as readonly unknown[]).includes(
    access.recipientRule,
  );

const invalidToken = (): UnauthorizedError =>
  new UnauthorizedError(
    "Invalid API token",
    undefined,
    ErrorCodes.API_TOKEN_INVALID,
  );

/** The access of an authenticated request. Fails closed if the guard above was
 *  not mounted. */
export const requireAccess = (req: Request): ApiAccess => {
  if (!req.apiAuth) {
    throw new UnauthorizedError(
      "Missing API token",
      undefined,
      ErrorCodes.API_TOKEN_MISSING,
    );
  }
  return req.apiAuth;
};

/**
 * Checks a route's scope and, when it has a `:deviceId`, that the token reaches
 * that device. A device out of reach does not exist for the caller (R3).
 */
export function requireApiScope(scope: ApiTokenScope) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const access = requireAccess(req);
      if (!access.scopes.includes(scope)) {
        throw new ForbiddenError(
          "The token does not have the required scope",
          undefined,
          ErrorCodes.API_TOKEN_SCOPE_REQUIRED,
        );
      }
      const { deviceId } = req.params;
      if (deviceId !== undefined && !canUseDevice(access, deviceId)) {
        throw new NotFoundError(
          "Device not found",
          undefined,
          ErrorCodes.DEVICE_NOT_FOUND,
        );
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
