import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { hadNoAnswer } from "@/modules/official";

// The limits of the API, which also ignores the spaces around.
const required = (value: string) => (value.trim() ? null : "required");
/** A token pasted to replace the one of a device. */
export const validateToken = (value: string) =>
  required(value) ?? (/^\S{20,1000}$/.test(value.trim()) ? null : "notAToken");

/** Nobody knows whether the device was created. A failure of the API itself says
 *  nothing: Meta, for example, can fail before or after it, and then undoing it
 *  can fail too. The only one that always comes before is `OFFICIAL_DISABLED`. */
export const isOutcomeUnknown = (error: unknown): boolean =>
  hadNoAnswer(error) &&
  !(error instanceof AppError && error.code === ErrorCodes.OFFICIAL_DISABLED);
