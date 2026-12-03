import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";

const RETRY_DELAY_MS = 1_000;

/** The API only answers these after it looked for the idempotency key. */
const REFUSED_AFTER_KEY = new Set<string>([
  ErrorCodes.WINDOW_CLOSED,
  ErrorCodes.TEMPLATE_NOT_FOUND,
  ErrorCodes.TEMPLATE_NOT_SENDABLE,
  ErrorCodes.TEMPLATE_VARIABLES_INVALID,
  ErrorCodes.MEDIA_UNAVAILABLE,
]);

/** Nobody knows whether it was done: a timeout, no network, or a failure that
 *  can come after the API did it. */
export const hadNoAnswer = (error: unknown): boolean =>
  !(error instanceof AppError) ||
  error.statusCode === 0 ||
  error.statusCode === 408 ||
  error.statusCode >= 500;

/** Whether an error says that a message was not sent. Once a try had no answer,
 *  most refusals say nothing about it: a 429, for example, comes before the API
 *  looks for the key. */
export const provesNotSent = (
  error: unknown,
  hadUnansweredTry: boolean,
): boolean =>
  !hadNoAnswer(error) &&
  (!hadUnansweredTry ||
    (error instanceof AppError && REFUSED_AFTER_KEY.has(error.code)));

/** Tries once more when there was no answer. `attempt` must always use the same
 *  idempotency key, so it can never send twice. */
export async function withOneRetry<T>(attempt: () => Promise<T>): Promise<T> {
  try {
    return await attempt();
  } catch (first) {
    if (!hadNoAnswer(first)) throw first;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    try {
      return await attempt();
    } catch (second) {
      // If it is still not known, the first error says so.
      throw provesNotSent(second, true) ? second : first;
    }
  }
}

/** The API says that the message does not exist. Not any 404: one from a proxy,
 *  during a deploy, says nothing about it. */
export const isMessageGone = (error: unknown): boolean =>
  error instanceof AppError &&
  error.statusCode === 404 &&
  error.code === ErrorCodes.MESSAGE_NOT_FOUND;
