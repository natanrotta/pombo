/** An API token pasted into the URL by mistake. */
const API_TOKEN = /pgo_[A-Za-z0-9]+/g;

/**
 * A URL that is safe to log or report: without the query string, which can
 * carry personal data or a token, and without any API token in the path.
 */
export const pathOnly = (url: string): string =>
  (url.split("?")[0] ?? "").replace(API_TOKEN, "[REDACTED]");
