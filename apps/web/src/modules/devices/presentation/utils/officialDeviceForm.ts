import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { hadNoAnswer } from "@/modules/official";

/** Nobody knows whether the device was created. A failure of the API itself says
 *  nothing: Meta, for example, can fail before or after it, and then undoing it
 *  can fail too. The only one that always comes before is `OFFICIAL_DISABLED`. */
export const isOutcomeUnknown = (error: unknown): boolean =>
  hadNoAnswer(error) &&
  !(error instanceof AppError && error.code === ErrorCodes.OFFICIAL_DISABLED);
