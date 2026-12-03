import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { hadNoAnswer } from "@/modules/official";

/** Nobody knows whether the account was registered. `INSTAGRAM_DISABLED` is
 *  the only failure that always comes before. */
export const isInstagramOutcomeUnknown = (error: unknown): boolean =>
  hadNoAnswer(error) &&
  !(error instanceof AppError && error.code === ErrorCodes.INSTAGRAM_DISABLED);
