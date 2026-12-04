import { type MetaErrorReason, metaErrorRule } from "@pingo/shared-types";
import { AppError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Enough for who investigates. */
const MAX_DETAILS = 500;

const OUTSIDE_WINDOW = new Set([2534022, 2018278, 2018065]);
const NOT_THREAD_OWNER = new Set([2534037, 2018300]);
const RATE_LIMITS = new Set([4, 17, 32, 613, 80002, 80006]);

/**
 * What an error of Instagram's means. Its codes only say it with the subcode:
 * code 10 is a missing permission, or a message outside of the 24 h window, and
 * reading it as the first would stop the device.
 */
export function instagramErrorReason(
  code: number | null,
  subcode: number | null,
): MetaErrorReason {
  if (code === null) return "unknown_error";
  if (subcode !== null && OUTSIDE_WINDOW.has(subcode)) {
    return "reply_window_closed";
  }
  if (subcode !== null && NOT_THREAD_OWNER.has(subcode)) {
    return "not_thread_owner";
  }
  if (RATE_LIMITS.has(code)) return "rate_limited";
  switch (code) {
    case 1:
    case 2:
      return "meta_unavailable";
    case 190:
      return "auth_invalid";
    case 551:
      return "recipient_unavailable";
    case 200:
      if (subcode === 2534041) return "messages_access_disabled";
      if (subcode === 2018028) return "app_review_required";
      return "permission_missing";
    case 100:
      switch (subcode) {
        case 2534014:
          return "recipient_unavailable";
        case 2534025:
          return "private_reply_unavailable";
        case 2534029:
          return "account_blocked";
        case 2018008:
        case 2018109:
          return "media_upload_failed";
        default:
          return "invalid_request";
      }
  }
  if (code === 3 || code === 10 || (code >= 200 && code <= 299)) {
    return "permission_missing";
  }
  return "unknown_error";
}

/** Meta answered with an error. `details` can quote what was sent, and never
 *  goes to a log. */
export class InstagramApiError extends AppError {
  readonly reason: MetaErrorReason;
  readonly metaDetails: string | null;

  constructor(
    readonly metaCode: number | null,
    readonly metaSubcode: number | null,
    details: string | null,
  ) {
    super(
      `Meta refused the request (${metaCode ?? "no code"})`,
      422,
      ErrorCodes.META_REQUEST_FAILED,
    );
    this.reason = instagramErrorReason(metaCode, metaSubcode);
    this.metaDetails = details?.slice(0, MAX_DETAILS) ?? null;
  }

  /** Asking again is worth it. */
  get canRetry(): boolean {
    return metaErrorRule(this.reason).retry === true;
  }

  /** It may have done what was asked, even so. */
  get mayHaveArrived(): boolean {
    return metaErrorRule(this.reason).isDoubtful === true;
  }
}

/** There was no answer that can be understood. If the request left, nobody knows
 *  whether Meta did what was asked. */
export class InstagramUnreachableError extends AppError {
  constructor(readonly mayHaveArrived: boolean) {
    super("Meta did not answer", 503, ErrorCodes.META_UNAVAILABLE);
  }
}

/** The login reaches the account, but may not subscribe its Page: without
 *  that, Meta never calls about the account. */
export class InstagramPageAccessError extends AppError {
  constructor() {
    super(
      "The token may not manage the Page of this account",
      400,
      ErrorCodes.INSTAGRAM_PAGE_PERMISSION_MISSING,
    );
  }
}

/** The login reaches the account, but no Facebook Page linked to it: there
 *  is nothing to subscribe, so Meta would never call about the account. */
export class InstagramPageNotFoundError extends AppError {
  constructor() {
    super(
      "The login reaches no Facebook Page linked to this account",
      400,
      ErrorCodes.INSTAGRAM_PAGE_NOT_FOUND,
    );
  }
}

/** An answer Meta refused, asked for again with the same key: Meta is not asked
 *  twice, and the refusal is repeated. A new key tries again. */
export class InstagramReplyRefusedError extends AppError {
  constructor(reason: string | null) {
    super(
      "Meta refused this answer. Send it again with a new Idempotency-Key",
      422,
      ErrorCodes.META_REQUEST_FAILED,
      true,
      reason ? { reason } : undefined,
    );
  }
}
