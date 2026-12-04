import type {
  FailedSendDetailsDTO,
  MessageErrorDTO,
  MessageStatus,
} from "@pingo/shared-types";
import {
  type StoredMessageError,
  toMessageError,
} from "@modules/conversations/domain/value-object/message-error";
import { AppError, ConflictError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Why a send failed. `refused` says that Meta answered, and said no. */
export interface SendFailure extends StoredMessageError {
  refused: boolean;
}

/** A send as a replay of its key needs it. */
export interface SavedSend {
  id: string;
  chatId: string;
  requestHash: string;
  status: MessageStatus;
  error: MessageErrorDTO | null;
}

/**
 * A send to Meta failed: the message is in the chat, FAILED, and nothing sends
 * it again by itself. 422 when Meta refused it (it gave a code), 503 when
 * nobody knows what Meta did. `details` names the message, for
 * `POST …/messages/:id/resend`.
 */
export class FailedSendError extends AppError {
  constructor(
    details: FailedSendDetailsDTO,
    refused = details.error.code !== null,
  ) {
    const { code } = details.error;
    if (!refused) {
      super("Meta did not answer", 503, ErrorCodes.META_UNAVAILABLE, true, {
        ...details,
      });
    } else {
      super(
        `Meta refused the request (${code ?? "no code"})`,
        422,
        ErrorCodes.META_REQUEST_FAILED,
        true,
        { ...details },
      );
    }
  }
}

/**
 * What the same key answers with: the send as it is now. One that failed
 * raises the same error again (a new key, or the resend, tries again); one
 * still PENDING is being sent by another request, and the caller polls it.
 */
export function replaySend<T extends SavedSend>(
  saved: T,
  requestHash: string,
): T {
  if (saved.requestHash !== requestHash) {
    throw new ConflictError(
      "This Idempotency-Key was already used with a different payload",
      undefined,
      ErrorCodes.IDEMPOTENCY_KEY_CONFLICT,
    );
  }
  if (saved.status === "FAILED" && saved.error) {
    throw new FailedSendError({
      messageId: saved.id,
      chatId: saved.chatId,
      error: saved.error,
    });
  }
  return saved;
}

export interface SendNowSteps<Sent> {
  /** Asks Meta, outside of any transaction. */
  call(): Promise<Sent>;
  /** Meta took it: the message gets Meta's id and its new status. */
  complete(sent: Sent): Promise<void>;
  /** The message becomes FAILED, with why. */
  fail(failure: StoredMessageError): Promise<void>;
  /** What an error of `call` says, when it is Meta's (a refusal, or no
   *  answer); null for anything else. */
  failureOf(error: unknown): SendFailure | null;
}

/**
 * Sends a message that is already saved as PENDING, in the request that asked
 * for it, and saves what Meta answered before the request ends. Meta has no
 * idempotency key, so nothing is tried twice: any outcome but Meta taking it
 * is FAILED, also when the request may have arrived, and a person sends it
 * again (`resend`). A later status of Meta's still moves the message forward.
 *
 * A request that dies between the two writes leaves the message PENDING: the
 * next boot fails it as `interrupted`.
 */
export async function sendNow<Sent>(
  saved: { id: string; chatId: string },
  steps: SendNowSteps<Sent>,
): Promise<void> {
  let sent: Sent;
  try {
    sent = await steps.call();
  } catch (error) {
    const failure = steps.failureOf(error);
    await steps.fail(
      failure ?? { code: null, reason: "unknown_error", details: null },
    );
    // Not Meta's: a fault of ours, reported as one.
    if (!failure) throw error;
    throw new FailedSendError(
      {
        messageId: saved.id,
        chatId: saved.chatId,
        error: toMessageError(failure),
      },
      failure.refused,
    );
  }
  // Outside of the try: Meta has it, so a failure to save that must not look
  // like a failure to send.
  await steps.complete(sent);
}
