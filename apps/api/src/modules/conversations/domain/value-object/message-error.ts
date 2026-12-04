import {
  MESSAGE_ERROR_REASONS,
  type MessageErrorDTO,
  type MessageErrorReason,
  META_ERROR_REASONS,
  type MetaErrorReason,
  metaErrorReason,
  metaErrorRule,
} from "@pingo/shared-types";

/** Why a message failed, as its row keeps it. */
export interface StoredMessageError {
  /** Meta's code; null when it was not Meta who refused it. */
  code: number | null;
  reason: MessageErrorReason;
  details: string | null;
}

const isMetaReason = (reason: string): reason is MetaErrorReason =>
  (META_ERROR_REASONS as readonly string[]).includes(reason);

/** The error for who is told about it, with what a person can do. Only Meta's
 *  reasons have something to do. */
export const toMessageError = ({
  code,
  reason,
  details,
}: StoredMessageError): MessageErrorDTO => ({
  reason,
  code,
  details,
  action: isMetaReason(reason) ? (metaErrorRule(reason).action ?? null) : null,
});

/**
 * The error of a row; null when it has none. A reason that is not in the list
 * is a word of the WhatsApp connector's: it reads as unknown, and the word is
 * kept as the details.
 */
export function readMessageError(row: {
  error_code: number | null;
  error_reason: string | null;
  error_details: string | null;
}): MessageErrorDTO | null {
  const { error_code: code, error_reason: stored } = row;
  if (code === null && stored === null) return null;
  const reason = MESSAGE_ERROR_REASONS.find((known) => known === stored);
  if (reason)
    return toMessageError({ code, reason, details: row.error_details });
  return toMessageError({
    code,
    reason: metaErrorReason(code),
    details: row.error_details ?? (code === null ? stored : null),
  });
}
