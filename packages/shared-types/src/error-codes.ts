/**
 * Every error code the API can put on the wire (`error.code` in the response
 * envelope). One entry per code the API actually throws or responds with.
 * The API's `error-codes.spec.ts` pins the locale parity, so adding a code
 * means adding its message to `apps/api/src/shared/i18n/locales/{pt-BR,en,es}/
 * errors.json`. The web client branches on these values, never on `message`.
 */
export const ErrorCodes = {
  // Fallback — used when an unknown/uncategorized error bubbles up.
  // Keeps the client response shape stable and gives the error reporter a
  // consistent grouping key.
  GENERIC_ERROR: "GENERIC_ERROR",

  // User
  USER_NOT_FOUND: "USER_NOT_FOUND",
  /** Sign-in / refresh on a user whose status is not ACTIVE. */
  ACCOUNT_BLOCKED: "ACCOUNT_BLOCKED",

  // Auth
  AUTH_INVALID_CREDENTIALS: "AUTH_INVALID_CREDENTIALS",
  AUTH_TOKEN_EXPIRED: "AUTH_TOKEN_EXPIRED",
  AUTH_TOKEN_INVALID: "AUTH_TOKEN_INVALID",
  AUTH_TOKEN_REVOKED: "AUTH_TOKEN_REVOKED",
  AUTH_NO_TOKEN: "AUTH_NO_TOKEN",
  AUTH_EMAIL_ALREADY_EXISTS: "AUTH_EMAIL_ALREADY_EXISTS",
  AUTH_GOOGLE_ONLY: "AUTH_GOOGLE_ONLY",
  AUTH_GOOGLE_TOKEN_INVALID: "AUTH_GOOGLE_TOKEN_INVALID",
  AUTH_PASSWORD_RESET_TOKEN_INVALID: "AUTH_PASSWORD_RESET_TOKEN_INVALID",
  AUTH_PASSWORD_RESET_TOKEN_EXPIRED: "AUTH_PASSWORD_RESET_TOKEN_EXPIRED",
  AUTH_PASSWORD_RESET_TOKEN_USED: "AUTH_PASSWORD_RESET_TOKEN_USED",
  /** Wrong e-mail-confirmation PIN. Intentionally vague to avoid leaking how
   *  many digits matched. */
  AUTH_EMAIL_VERIFICATION_PIN_INVALID: "AUTH_EMAIL_VERIFICATION_PIN_INVALID",
  /** PIN expired, never issued, or already consumed — the user must request
   *  a new code. */
  AUTH_EMAIL_VERIFICATION_PIN_EXPIRED: "AUTH_EMAIL_VERIFICATION_PIN_EXPIRED",
  /** Too many wrong attempts (lockout) or a resend requested inside the
   *  cooldown window. */
  AUTH_EMAIL_VERIFICATION_RATE_LIMITED: "AUTH_EMAIL_VERIFICATION_RATE_LIMITED",
  /** The e-mail was already confirmed — the FE should move on. */
  AUTH_EMAIL_ALREADY_VERIFIED: "AUTH_EMAIL_ALREADY_VERIFIED",

  // Phone
  /** Phone parts (country_code + national_number) didn't yield a valid E.164.
   *  Surfaced when the user types a number that fails region validation. */
  INVALID_PHONE: "INVALID_PHONE",

  // File
  FILE_REQUIRED: "FILE_REQUIRED",
  FILE_INVALID_TYPE: "FILE_INVALID_TYPE",
  FILE_UPLOAD_FAILED: "FILE_UPLOAD_FAILED",
  FILE_DOWNLOAD_FAILED: "FILE_DOWNLOAD_FAILED",

  // Mail
  MAIL_SEND_FAILED: "MAIL_SEND_FAILED",

  // Rate limiting (one code per shield so the FE can tell them apart)
  AUTH_RATE_LIMIT: "AUTH_RATE_LIMIT",
  /** Anonymous /api/public/* surface — coarse IP-keyed HTTP shield. The
   *  use-case layer still owns the per-resource brute-force guard. */
  PUBLIC_RATE_LIMIT: "PUBLIC_RATE_LIMIT",

  // WhatsApp Gateway — devices
  DEVICE_NOT_FOUND: "DEVICE_NOT_FOUND",
  /** Registration with a name another device of the account already owns. */
  DEVICE_NAME_TAKEN: "DEVICE_NAME_TAKEN",
  /** `POST /devices/:id/connect` on a device whose socket is already live. */
  DEVICE_ALREADY_CONNECTED: "DEVICE_ALREADY_CONNECTED",
  /** An operation that needs a live session (groups, media, read receipts) on
   *  an offline device. */
  DEVICE_OFFLINE: "DEVICE_OFFLINE",
  /** Connecting while WhatsApp's temporary ban lasts. */
  DEVICE_TEMP_BANNED: "DEVICE_TEMP_BANNED",
  /** A pairing code for a device that still has its pairing. */
  DEVICE_ALREADY_PAIRED: "DEVICE_ALREADY_PAIRED",
  /** WhatsApp did not start the pairing in time: try again. */
  PAIRING_UNAVAILABLE: "PAIRING_UNAVAILABLE",
  /** An operation of one type of device, on a device of the other type. */
  DEVICE_TYPE_MISMATCH: "DEVICE_TYPE_MISMATCH",
  /** The service that owns the sessions did not answer. */
  CONNECTOR_UNAVAILABLE: "CONNECTOR_UNAVAILABLE",
  /** WhatsApp refused or failed the operation. */
  WHATSAPP_REQUEST_FAILED: "WHATSAPP_REQUEST_FAILED",
  /** An import of the history needs a connected WhatsApp Web device. */
  HISTORY_SYNC_UNAVAILABLE: "HISTORY_SYNC_UNAVAILABLE",
  /** No import with this id in the account. */
  HISTORY_SYNC_NOT_FOUND: "HISTORY_SYNC_NOT_FOUND",

  // WhatsApp Official (Meta)
  /** This Pingo has no Meta app configured. */
  OFFICIAL_DISABLED: "OFFICIAL_DISABLED",
  /** Meta does not accept the token, or it belongs to another app. */
  OFFICIAL_TOKEN_INVALID: "OFFICIAL_TOKEN_INVALID",
  /** The token cannot manage and send for this WhatsApp Business Account. */
  OFFICIAL_TOKEN_NO_ACCESS: "OFFICIAL_TOKEN_NO_ACCESS",
  /** The number does not belong to the WhatsApp Business Account. */
  OFFICIAL_PHONE_NOT_FOUND: "OFFICIAL_PHONE_NOT_FOUND",
  /** The number, or its business account, is already in use. */
  OFFICIAL_ALREADY_REGISTERED: "OFFICIAL_ALREADY_REGISTERED",
  /** Meta did not answer, or failed. */
  META_UNAVAILABLE: "META_UNAVAILABLE",
  /** The login with Facebook kept for the signup expired: log in again. */
  SIGNUP_SESSION_EXPIRED: "SIGNUP_SESSION_EXPIRED",
  /** The login with Facebook did not give the channel's permissions: its
   *  configuration at Meta does not ask for them, or a later login replaced
   *  them. */
  SIGNUP_PERMISSIONS_MISSING: "SIGNUP_PERMISSIONS_MISSING",
  /** This Pingo has no Instagram: `INSTAGRAM_ENABLED` is off. */
  INSTAGRAM_DISABLED: "INSTAGRAM_DISABLED",
  /** Meta does not accept the token, or it does not reach this account. */
  INSTAGRAM_TOKEN_INVALID: "INSTAGRAM_TOKEN_INVALID",
  /** The login may not subscribe the account's Page (`pages_manage_metadata`,
   *  `pages_messaging`), so Meta would never call about it. */
  INSTAGRAM_PAGE_PERMISSION_MISSING: "INSTAGRAM_PAGE_PERMISSION_MISSING",
  /** The login reaches no Facebook Page linked to the account: without a
   *  Page to subscribe, Meta would never call about it. */
  INSTAGRAM_PAGE_NOT_FOUND: "INSTAGRAM_PAGE_NOT_FOUND",
  /** The account is already a device, of this or of another account. */
  INSTAGRAM_ALREADY_REGISTERED: "INSTAGRAM_ALREADY_REGISTERED",
  /** Only one private answer per comment, within 7 days, and not after a live. */
  INSTAGRAM_REPLY_UNAVAILABLE: "INSTAGRAM_REPLY_UNAVAILABLE",
  /** The chat only has comments and mentions: the person never wrote in a
   *  direct message, so nothing can be sent there. */
  INSTAGRAM_PUBLIC_ONLY_CHAT: "INSTAGRAM_PUBLIC_ONLY_CHAT",
  /** Meta refused the operation. */
  META_REQUEST_FAILED: "META_REQUEST_FAILED",
  /** This type of device cannot send this kind of message, or do this. */
  CHANNEL_NOT_SUPPORTED: "CHANNEL_NOT_SUPPORTED",
  /** Only one of our own messages, recent enough and still there, is deleted
   *  for everyone. */
  MESSAGE_NOT_DELETABLE: "MESSAGE_NOT_DELETABLE",
  /** Only a message that failed, and that still has what it sent, is sent
   *  again (`POST …/messages/:id/resend`). */
  MESSAGE_NOT_RESENDABLE: "MESSAGE_NOT_RESENDABLE",
  /** An official number reacts only to a message the person sent in the last
   *  30 days, still there. */
  MESSAGE_NOT_REACTABLE: "MESSAGE_NOT_REACTABLE",
  /** Outside of the 24 h window, only a template can be sent. */
  WINDOW_CLOSED: "WINDOW_CLOSED",
  TEMPLATE_NOT_FOUND: "TEMPLATE_NOT_FOUND",
  /** It is not approved, or it has a part that Pingo cannot send. */
  TEMPLATE_NOT_SENDABLE: "TEMPLATE_NOT_SENDABLE",
  /** A variable or the file of the header is missing, or is one too many. */
  TEMPLATE_VARIABLES_INVALID: "TEMPLATE_VARIABLES_INVALID",

  // WhatsApp Gateway — messaging
  MESSAGE_NOT_FOUND: "MESSAGE_NOT_FOUND",
  /** Same `Idempotency-Key` + a DIFFERENT payload. (Same key + same payload
   *  replays the original 202 and is NOT an error.) */
  IDEMPOTENCY_KEY_CONFLICT: "IDEMPOTENCY_KEY_CONFLICT",
  /** The target number is not a WhatsApp account. */
  NUMBER_NOT_ON_WHATSAPP: "NUMBER_NOT_ON_WHATSAPP",
  /** The daily limit of people who never wrote to this number. */
  FIRST_CONTACT_LIMIT: "FIRST_CONTACT_LIMIT",
  /** WhatsApp restricted first contacts from this number for now. */
  OUTREACH_PAUSED: "OUTREACH_PAUSED",

  // Conversations
  CHAT_NOT_FOUND: "CHAT_NOT_FOUND",
  /** The message has no media, or WhatsApp no longer has it. */
  MEDIA_UNAVAILABLE: "MEDIA_UNAVAILABLE",
  MEDIA_NOT_FOUND: "MEDIA_NOT_FOUND",
  MEDIA_TOO_LARGE: "MEDIA_TOO_LARGE",
  /** The file of `POST /media` stopped arriving, or arrived too slowly. */
  UPLOAD_TOO_SLOW: "UPLOAD_TOO_SLOW",
  /** The account sent as many files to `POST /media` as a day allows. */
  UPLOAD_QUOTA_EXCEEDED: "UPLOAD_QUOTA_EXCEEDED",
  /** The chat has a newer message than the one the caller read. */
  CHAT_CHANGED: "CHAT_CHANGED",

  /** A session operation while the API runs with `WHATSAPP_ENABLED=false`. */
  WA_GATEWAY_DISABLED: "WA_GATEWAY_DISABLED",

  // WhatsApp Gateway — webhooks
  /** An outbound fetch (webhook delivery) targeted a non-public address —
   *  SEC-C6 guard. */
  OUTBOUND_URL_BLOCKED: "OUTBOUND_URL_BLOCKED",
  WEBHOOK_DELIVERY_NOT_FOUND: "WEBHOOK_DELIVERY_NOT_FOUND",
  /** A webhook URL, or its test, for a hook this type of device never calls
   *  (`DEVICE_TYPE_WEBHOOKS`). */
  WEBHOOK_NOT_AVAILABLE: "WEBHOOK_NOT_AVAILABLE",
  /** A webhook test for a hook with no saved URL. */
  WEBHOOK_URL_MISSING: "WEBHOOK_URL_MISSING",

  // WhatsApp Gateway — API tokens (Authorization: Bearer pgo_…)
  /** No `Authorization: Bearer` API token on `/api/v1` or `/api/mcp`. */
  API_TOKEN_MISSING: "API_TOKEN_MISSING",
  /** The presented API token is unknown OR revoked — the two are intentionally
   *  indistinguishable to the caller. */
  API_TOKEN_INVALID: "API_TOKEN_INVALID",
  /** Revoking a token that does not exist or was already revoked. */
  API_TOKEN_NOT_FOUND: "API_TOKEN_NOT_FOUND",
  /** The token does not have the scope the operation needs. */
  API_TOKEN_SCOPE_REQUIRED: "API_TOKEN_SCOPE_REQUIRED",
  /** The token may not send to this recipient. */
  RECIPIENT_NOT_ALLOWED: "RECIPIENT_NOT_ALLOWED",
  /** The token sends only to who already wrote to the device (its recipient
   *  rule is `known`), and this person never did. */
  RECIPIENT_NOT_KNOWN: "RECIPIENT_NOT_KNOWN",
  MEDIA_URL_NOT_ALLOWED: "MEDIA_URL_NOT_ALLOWED",

  // Contacts
  CONTACT_NOT_FOUND: "CONTACT_NOT_FOUND",
  /** Another live contact of the account has this e-mail. */
  CONTACT_EMAIL_TAKEN: "CONTACT_EMAIL_TAKEN",
  /** Another live contact of the account has this phone. */
  CONTACT_PHONE_TAKEN: "CONTACT_PHONE_TAKEN",
  /** A contact made by hand or imported needs an e-mail or a phone. */
  CONTACT_NEEDS_EMAIL_OR_PHONE: "CONTACT_NEEDS_EMAIL_OR_PHONE",
  /** Not a phone number of the country given (BR when none). */
  CONTACT_INVALID_PHONE: "CONTACT_INVALID_PHONE",
  CONTACT_INVALID_EMAIL: "CONTACT_INVALID_EMAIL",
  TAG_NOT_FOUND: "TAG_NOT_FOUND",
  /** The account already has a tag with this label, whatever its case. */
  TAG_LABEL_TAKEN: "TAG_LABEL_TAKEN",

  // Transport-level (HTTP status defaults). Used by AppError subclasses and by
  // middleware that responds outside of a thrown AppError (rate-limit, 404
  // fallback).
  BAD_REQUEST: "BAD_REQUEST",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  TOO_MANY_REQUESTS: "TOO_MANY_REQUESTS",
  RATE_LIMIT: "RATE_LIMIT",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];
