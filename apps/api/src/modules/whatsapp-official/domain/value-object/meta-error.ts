import {
  type MetaErrorReason,
  metaErrorReason,
  metaErrorRule,
} from "@pingo/shared-types";
import { AppError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

/** Enough for who investigates. */
const MAX_DETAILS = 500;

/** Meta answered with an error. Its message is
 *  ours: `details` can quote what was sent, and never goes to a log. */
export class MetaApiError extends AppError {
  readonly metaCode: number | null;
  readonly metaDetails: string | null;
  /** Meta's finer code, which tells one refusal from another. */
  readonly metaSubcode: number | null;

  constructor(
    metaCode: number | null,
    metaDetails: string | null,
    metaSubcode: number | null = null,
  ) {
    super(
      `Meta refused the request (${metaCode ?? "no code"})`,
      422,
      ErrorCodes.META_REQUEST_FAILED,
    );
    this.metaCode = metaCode;
    this.metaDetails = metaDetails?.slice(0, MAX_DETAILS) ?? null;
    this.metaSubcode = metaSubcode;
  }

  get reason(): MetaErrorReason {
    return metaErrorReason(this.metaCode);
  }

  /** Asking again is worth it. To repeat a send, see `mayHaveArrived` too. */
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
export class MetaUnreachableError extends AppError {
  constructor(readonly mayHaveArrived: boolean) {
    super("Meta did not answer", 503, ErrorCodes.META_UNAVAILABLE);
  }
}
