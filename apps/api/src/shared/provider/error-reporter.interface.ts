/** What goes with a report: opaque ids, codes and names only. Never content,
 *  a phone, a name or a secret. */
export type ErrorReportContext = Record<string, string | number | null>;

/**
 * Tells who operates the system of a failure that was handled, so no request
 * fails with it and nobody would see it otherwise. A failure that reaches the
 * HTTP error handler or a dead letter is already reported there.
 */
export interface IErrorReporter {
  /** Never fails and is never waited for. `expected` is a refusal of the
   *  outside world (a warning); anything else is a fault (an error). */
  report(error: unknown, context: ErrorReportContext, expected?: boolean): void;
}
