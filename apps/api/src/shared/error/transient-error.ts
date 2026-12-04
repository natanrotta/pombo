import { AppError, InternalError } from "./app-error";

/** The database could not do it now (no connection, a timeout, a deadlock, a
 *  serialization failure): the same work may pass a moment later. */
export class DatabaseUnavailableError extends InternalError {
  constructor(details?: unknown) {
    super("Database unavailable", details);
  }
}

/** Too many requests, or somebody between us and the answer is down. */
const TRANSIENT_STATUS = new Set([429, 502, 503, 504]);

/**
 * Whether trying the same work again, unchanged, may pass. Only what is known
 * to pass with time: the database being unavailable, a service that did not
 * answer or asks to slow down, and an error that says so itself (`canRetry`,
 * as the errors of Meta's APIs do). Anything else is permanent, a fault of
 * ours included: asking again would fail the same way.
 */
export function isTransientError(error: unknown): boolean {
  if (!(error instanceof AppError)) return false;
  if (error instanceof DatabaseUnavailableError) return true;
  if ("canRetry" in error) return error.canRetry === true;
  return TRANSIENT_STATUS.has(error.statusCode);
}
