/** A unique key per send. `crypto.randomUUID` only exists in a secure context
 *  (HTTPS/localhost), so plain-HTTP dev origins fall back to a non-crypto
 *  string: uniqueness, not entropy, is all the key needs. */
export function newIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `pgo-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
