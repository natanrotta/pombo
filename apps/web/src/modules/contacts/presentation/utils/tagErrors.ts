import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";

/** The key (namespace `contacts`) of a refusal the tags drawer says beside the
 *  label; `null` for any other error, which is said in a toast. */
export function tagErrorKey(error: unknown): string | null {
  return error instanceof AppError && error.code === ErrorCodes.TAG_LABEL_TAKEN
    ? "tags.errors.labelTaken"
    : null;
}
