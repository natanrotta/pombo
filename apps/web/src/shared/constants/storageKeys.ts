export const STORAGE_KEYS = {
  language: "@pingo-web:language",
  /** Scoped `email:verify` token held during the (pre-session) signup flow.
   *  Kept in **sessionStorage** (survives a same-tab refresh of /verify-email,
   *  clears on tab close) and sent as a Bearer ONLY on /auth/email-verification/*
   *  requests — see httpClient. The real session never uses this; it lives in
   *  the httpOnly access cookie. */
  emailVerifyToken: "@pingo-web:email-verify-token",
  /** Recently used Sandbox recipient numbers (raw digits, most-recent first),
   *  surfaced as suggestions when the recipient input is focused. Convenience
   *  only — cleared safely at any time, never contains sensitive data. */
  sandboxRecentRecipients: "@pingo-web:sandbox-recent-recipients",
  /** Device list layout (`list` | `grouped` by type). A browser preference:
   *  it survives a sign-out. */
  devicesView: "@pingo-web:devices-view",
  /** The text size (`sm` | `md` | `lg`). A browser preference: it survives a
   *  sign-out. */
  textSize: "@pingo-web:text-size",
  /** The history sync widget is shrunk to its pill (`1`). Session-scoped. */
  historySyncMinimized: "@pingo-web:history-sync-minimized",
} as const;

/** Prefix shared by every key this app writes to web storage. */
export const STORAGE_KEY_PREFIX = "@pingo-web:";

/** Device preferences — they belong to the browser, not to the signed-in
 *  account, so they survive a sign-out. Everything else under the prefix is
 *  session-scoped and is wiped (see `clearSessionScopedStorage`). */
export const DEVICE_PREFERENCE_KEYS: readonly string[] = [
  STORAGE_KEYS.language,
  STORAGE_KEYS.devicesView,
  STORAGE_KEYS.textSize,
];
