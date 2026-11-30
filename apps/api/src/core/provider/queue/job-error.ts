import { AppError } from "@shared/error";

const MAX_LENGTH = 300;

export interface JobError {
  kind: string;
  message: string;
}

/**
 * What can be stored about an error. Only the message of our own errors: one
 * from a library can quote its input, such as the text of somebody's message.
 * Of those, it is the place in the code that tells what happened.
 */
export function describeError(error: unknown): JobError {
  if (!(error instanceof Error)) return { kind: "unknown", message: "" };
  const code = (error as { code?: unknown }).code;
  const kind =
    typeof code === "string" && /^\w+$/.test(code) ? code : error.name;
  const message =
    error instanceof AppError ? error.message : firstFrame(error.stack);
  return { kind, message: message.slice(0, MAX_LENGTH) };
}

const firstFrame = (stack = ""): string =>
  stack
    .split("\n")
    .find((line) => /^\s+at /.test(line))
    ?.trim() ?? "";

/** The same error, with its class and its stack, and without the text that must
 *  not leave. */
export function toReportableError(error: unknown): Error {
  if (error instanceof AppError) return error;
  const described = describeError(error);
  const safe = new Error(formatJobError(described));
  if (!(error instanceof Error)) return safe;
  safe.name = error.name;
  const frames = (error.stack ?? "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line));
  safe.stack = [`${safe.name}: ${safe.message}`, ...frames].join("\n");
  return safe;
}

/** Redis only keeps the text of an error, so it has both parts. */
export const formatJobError = ({ kind, message }: JobError): string =>
  `${kind}: ${message}`;

export function parseJobError(text: string | undefined): JobError {
  const match = /^(\w+): (.*)$/s.exec(text ?? "");
  if (match) {
    return { kind: match[1]!, message: match[2]!.slice(0, MAX_LENGTH) };
  }
  // Not one of ours: BullMQ wrote it, about a job that stalled too many times.
  return { kind: "stalled", message: (text ?? "").slice(0, MAX_LENGTH) };
}
