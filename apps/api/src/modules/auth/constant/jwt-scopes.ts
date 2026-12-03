// Capability scopes for narrow-purpose JWTs. A scoped token is rejected by
// every route that doesn't explicitly opt in to it. Adding a new scope:
// declare it here, mint via `IJwtProvider.signScoped`, and gate the consumer
// route(s).
import { EMAIL_VERIFY_JWT_SCOPE } from "@pingo/shared-types";

export const JWT_SCOPES = {
  // Issued by sign-up to a freshly-registered (email+password) user whose
  // e-mail is not yet confirmed. Its payload carries `accountId: null`, so
  // `authMiddleware()` already rejects it on every account-bound route by
  // default — the only routes that accept it are the send/verify-PIN
  // endpoints gated by `emailVerificationAuthMiddleware()`. Value is shared
  // with the web client via `@pingo/shared-types` to prevent drift.
  EmailVerification: EMAIL_VERIFY_JWT_SCOPE,
} as const;

// The email-verify token must outlive the PIN itself so the user can request
// a fresh PIN (resend) without the session expiring underneath them. 60 min
// gives generous head-room over the 15-min PIN TTL.
export const EMAIL_VERIFICATION_TOKEN_TTL_SECONDS = 60 * 60;
