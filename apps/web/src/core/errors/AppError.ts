import type { ErrorCode } from "@pingo/shared-types";

/**
 * Domain-shaped error class for the frontend. Wraps any backend or network
 * failure with a typed `code` field that pages/hooks can branch on.
 *
 * `code` is typed as `ErrorCode | string`: the catalog is the shared wire
 * contract, and the extra `string` keeps a code newer than this bundle (or a
 * client-side one like `NETWORK_ERROR`) from breaking anything.
 */
export class AppError extends Error {
  public readonly code: ErrorCode | string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(
    message: string,
    code: ErrorCode | string = "UNKNOWN_ERROR",
    statusCode = 500,
    details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

/** A 429 from the API (any limiter); `details.retryAfter` carries the wait in
 *  seconds when the response exposed a `Retry-After` header. */
export function isRateLimitError(error: unknown): error is AppError {
  return error instanceof AppError && error.statusCode === 429;
}

/** The seconds a 429 asks to wait (`Retry-After`); null when it did not say,
 *  or not as a positive number of seconds (the header may carry a date). */
export function retryAfterSeconds(error: unknown): number | null {
  if (!isRateLimitError(error)) return null;
  const retryAfter = (error.details as { retryAfter?: unknown } | undefined)
    ?.retryAfter;
  return typeof retryAfter === "number" &&
    Number.isFinite(retryAfter) &&
    retryAfter > 0
    ? Math.ceil(retryAfter)
    : null;
}
