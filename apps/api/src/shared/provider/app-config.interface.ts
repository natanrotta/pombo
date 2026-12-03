/**
 * Application-facing view of the runtime configuration.
 *
 * The application layer must never import `@core/config` directly
 * (layer rule: domain ← application ← infrastructure). This port lists ONLY
 * the config values application code consumes; the composition root
 * (`core/container`) registers the parsed `env` object as the
 * implementation — it structurally satisfies this interface, which is why
 * the SCREAMING_CASE names are kept as-is.
 */
export interface AppConfig {
  PROCESS_ROLE: "all" | "web" | "worker";
  FRONTEND_URL: string;
  PASSWORD_RESET_TOKEN_TTL_MINUTES: number;
  EMAIL_VERIFICATION_PIN_TTL_MINUTES: number;

  /** Who gets the problem e-mails; empty turns them off. */
  ALERT_EMAIL_TO?: string | undefined;
  ALERT_DISCONNECTED_MINUTES: number;

  // ── WhatsApp ──────────────────────────────────────────────────────────────
  WHATSAPP_ENABLED: boolean;
  CONNECTOR_URL: string;
  CONNECTOR_TOKEN?: string | undefined;
  OUTBOX_TTL_HOURS: number;
  FIRST_CONTACTS_PER_DAY: number;
  DISCONNECT_DEBOUNCE_MS: number;
  WEBHOOK_TIMEOUT_MS: number;
  WEBHOOK_MAX_ATTEMPTS: number;
  WEBHOOK_RETRY_BASE_DELAY_MS: number;

  // ── WhatsApp Official ─────────────────────────────────────────────────────
  WHATSAPP_OFFICIAL_ENABLED: boolean;
  META_APP_ID?: string | undefined;
  META_APP_SECRET?: string | undefined;
  META_WEBHOOK_VERIFY_TOKEN?: string | undefined;
  META_WHATSAPP_SIGNUP_CONFIG_ID?: string | undefined;
  META_INSTAGRAM_SIGNUP_CONFIG_ID?: string | undefined;
  INSTAGRAM_APP_ID?: string | undefined;
  INSTAGRAM_APP_SECRET?: string | undefined;
  META_GRAPH_API_VERSION: string;
  INSTAGRAM_ENABLED: boolean;
  /** Where Meta reaches this API. */
  API_PUBLIC_URL: string;

  // ── Redis read-aside caches ───────────────────────────────────────────────
  CACHE_ENTITY_TTL_SECONDS: number;
  CACHE_API_TOKEN_TTL_SECONDS: number;
}
