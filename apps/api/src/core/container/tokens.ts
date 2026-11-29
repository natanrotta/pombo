/**
 * Single source of truth for DI tokens (tsyringe injection keys).
 *
 * tsyringe accepts arbitrary strings as `@inject(...)` tokens, which makes
 * typos silent runtime failures. This const collects every token in one place
 * so new registrations have a typed key, renames are find-and-replace, and IDE
 * autocomplete works at the registration site.
 *
 * Class-based tokens (e.g. `@inject(SomeService)`) are type-safe natively and
 * do not need an entry here.
 */
export const DI_TOKENS = {
  // ── Repositories ────────────────────────────────────────────────────────
  UserRepository: "UserRepository",
  PasswordResetTokenRepository: "PasswordResetTokenRepository",
  EmailVerificationPinRepository: "EmailVerificationPinRepository",
  /** Local quick login only: lists users across accounts. */
  DevUserRepository: "DevUserRepository",

  // Account (tenancy + public-API credential)
  ApiTokenRepository: "ApiTokenRepository",

  // WhatsApp
  DevicesRepository: "DevicesRepository",
  ConversationsRepository: "ConversationsRepository",
  DeviceEventsRepository: "DeviceEventsRepository",
  OutboxRepository: "OutboxRepository",
  WebhookDeliveriesRepository: "WebhookDeliveriesRepository",
  AlertsRepository: "AlertsRepository",
  RepliesRepository: "RepliesRepository",

  // ── Providers ──────────────────────────────────────────────────────────
  CacheProvider: "CacheProvider",
  /** Read-only Postgres health probe. */
  DatabaseStatusProvider: "DatabaseStatusProvider",
  /** node_exporter scrape adapter for host metrics. */
  NodeExporterMetricsProvider: "NodeExporterMetricsProvider",
  /** GitHub Actions adapter (CI/CD runs). */
  CiProvider: "CiProvider",
  HashProvider: "HashProvider",
  JwtProvider: "JwtProvider",
  StorageProvider: "StorageProvider",
  QueueProvider: "QueueProvider",
  FlowProducer: "FlowProducer",
  EventBus: "EventBus",
  LoggerProvider: "LoggerProvider",
  MailProvider: "MailProvider",

  /** Encrypts message content at rest (shared format with apps/connector). */
  ContentCipher: "ContentCipher",
  /** What the API asks the connector to do. Bound to a no-op when
   *  `WHATSAPP_ENABLED=false`. */
  WhatsAppGateway: "WhatsAppGateway",
  /** Signs and POSTs one webhook. */
  WebhookSender: "WebhookSender",

  // ── Application services ──────────────────────────────────────────────
  AuthProfileBuilder: "AuthProfileBuilder",

  // ── Config values ─────────────────────────────────────────────────────
  /** The parsed env object exposed through the `AppConfig` domain port, so
   *  application code consumes config via DI instead of importing
   *  `@core/config` (BASELINE R8 / B-C10). */
  AppConfig: "AppConfig",
  GoogleClientId: "GoogleClientId",
  /** Public FE base URL used when application use cases compose links the user
   *  will click (password-reset emails). Injected as a string so the
   *  application layer never imports `@core/config/env` (BASELINE R8). */
  FrontendUrl: "FrontendUrl",
  /** App version / git commit string surfaced by the health endpoint. */
  ApiVersion: "ApiVersion",
  /** Resolved `NODE_ENV`, injected as a string. */
  ApiEnv: "ApiEnv",
} as const;

export type DiToken = (typeof DI_TOKENS)[keyof typeof DI_TOKENS];
