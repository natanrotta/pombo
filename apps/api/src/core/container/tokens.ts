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
  /** Requests per account and hour on `/api/v1` and `/api/mcp`. */
  ApiUsageRepository: "ApiUsageRepository",
  /** One per process: counts the requests in memory and writes them in bulk. */
  ApiUsageRecorder: "ApiUsageRecorder",

  // WhatsApp
  DevicesRepository: "DevicesRepository",
  HistorySyncsRepository: "HistorySyncsRepository",
  DeviceProfilesRepository: "DeviceProfilesRepository",
  /** One per type of device: where its own profile is read. Each channel
   *  module registers its own; `RefreshDeviceProfileUseCase` picks one. */
  DeviceProfileSource: "DeviceProfileSource",
  ConversationsRepository: "ConversationsRepository",
  MessageMediaRepository: "MessageMediaRepository",
  MediaUploadsRepository: "MediaUploadsRepository",
  /** One per type of device: how it sends, marks as read and opens a file.
   *  Each channel module registers its own; `ChannelRegistry` picks one. */
  Channel: "Channel",
  DeviceEventsRepository: "DeviceEventsRepository",
  OutboxRepository: "OutboxRepository",
  WebhookDeliveriesRepository: "WebhookDeliveriesRepository",
  AlertsRepository: "AlertsRepository",
  RepliesRepository: "RepliesRepository",

  // WhatsApp Official
  OfficialAccountsRepository: "OfficialAccountsRepository",
  OfficialInboxRepository: "OfficialInboxRepository",
  OfficialSendsRepository: "OfficialSendsRepository",
  MessageTemplatesRepository: "MessageTemplatesRepository",

  // Instagram
  InstagramAccountsRepository: "InstagramAccountsRepository",
  InstagramInboxRepository: "InstagramInboxRepository",
  InstagramSendsRepository: "InstagramSendsRepository",
  InstagramInteractionsRepository: "InstagramInteractionsRepository",

  // Queues
  DeadLettersRepository: "DeadLettersRepository",
  MaintenanceTasksRepository: "MaintenanceTasksRepository",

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
  EventBus: "EventBus",
  LoggerProvider: "LoggerProvider",
  /** Reports a failure that was handled, so that nobody else would see it. */
  ErrorReporter: "ErrorReporter",
  /** Tries again in memory what a webhook of Meta's was early for
   *  (`shared/util/retry-later`). One per process. */
  RetryLater: "RetryLater",
  MailProvider: "MailProvider",

  /** Seals the receivers' webhook secrets, and fingerprints the sends. */
  SecretCipher: "SecretCipher",
  /** Seals the tokens of Meta, with a key that only the API has. */
  CredentialsCipher: "CredentialsCipher",
  /** Meta's Cloud API. */
  MetaCloudApi: "MetaCloudApi",
  /** Meta's APIs for Instagram. */
  InstagramGraphApi: "InstagramGraphApi",
  /** What the API asks the connector to do. Bound to a no-op when
   *  `WHATSAPP_ENABLED=false`. */
  WhatsAppGateway: "WhatsAppGateway",
  /** Tells at once that a device has new events. */
  DeviceEventsListener: "DeviceEventsListener",
  /** Tells the dashboard's live streams what changed, by account. */
  LiveEventsListener: "LiveEventsListener",
  /** Signs and POSTs one webhook. */
  WebhookSender: "WebhookSender",

  // ── Application services ──────────────────────────────────────────────
  AuthProfileBuilder: "AuthProfileBuilder",
  /** Calls Meta for a device, and saves what an error says about it. */
  OfficialMetaService: "OfficialMetaService",
  StartTemplateSyncService: "StartTemplateSyncService",
  /** Checks a token of Meta before it is saved. */
  MetaTokenService: "MetaTokenService",
  /** Calls Meta for an Instagram device, and saves what an error says. */
  InstagramApiService: "InstagramApiService",
  /** The picture URL of a post, per device, for a few minutes
   *  (`PreviewInstagramPostUseCase`). One per process. */
  InstagramPostPictures: "InstagramPostPictures",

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
