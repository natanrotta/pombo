import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { hadNoAnswer } from "@/modules/official";

/** The refusals the conversation words itself, by code (namespace
 *  `conversations`). */
const KEYS: Readonly<Record<string, string>> = {
  [ErrorCodes.RECIPIENT_NOT_KNOWN]: "actions.errors.recipientNotKnown",
  [ErrorCodes.MESSAGE_NOT_DELETABLE]: "actions.errors.notDeletable",
  [ErrorCodes.MESSAGE_NOT_REACTABLE]: "actions.errors.notReactable",
  [ErrorCodes.MESSAGE_NOT_RESENDABLE]: "actions.errors.notResendable",
  [ErrorCodes.WINDOW_CLOSED]: "actions.errors.windowClosed",
  [ErrorCodes.CHANNEL_NOT_SUPPORTED]: "actions.errors.notSupported",
  [ErrorCodes.MESSAGE_NOT_FOUND]: "actions.errors.notFound",
};

/** The key of the sentence that says why a reaction, a delete or a resend did
 *  not happen; `null` for any other refusal, whose own message (already in the
 *  user's language) is said. */
export function actionErrorKey(error: unknown): string | null {
  if (error instanceof AppError && KEYS[error.code]) return KEYS[error.code];
  return hadNoAnswer(error) ? "actions.errors.noAnswer" : null;
}
