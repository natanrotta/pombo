import "reflect-metadata";
import { randomBytes } from "node:crypto";
import { container } from "tsyringe";
import { env } from "@core/config";
import { DI_TOKENS } from "./tokens";

import { registerUserModule } from "@modules/user/user.module";
import { registerAuthModule } from "@modules/auth/auth.module";
import { registerAccountModule } from "@modules/account/account.module";
import { registerDevicesModule } from "@modules/devices/devices.module";
import { registerConversationsModule } from "@modules/conversations/conversations.module";
import { registerEventsModule } from "@modules/events/events.module";
import { registerMessagingModule } from "@modules/messaging/messaging.module";
import { registerAlertsModule } from "@modules/alerts/alerts.module";
import { registerRepliesModule } from "@modules/replies/replies.module";
import { registerQueuesModule } from "@modules/queues/queues.module";
import { registerWhatsAppOfficialModule } from "@modules/whatsapp-official/whatsapp-official.module";
import { registerInstagramModule } from "@modules/instagram/instagram.module";
import { registerWebhooksModule } from "@modules/webhooks/webhooks.module";
import { IMailProvider } from "@shared/provider/mail-provider.interface";
import { RetryLater } from "@shared/util/retry-later";
import type { IErrorReporter } from "@shared/provider/error-reporter.interface";
import { FacadeErrorReporter } from "@core/service/error-reporter/facade-error-reporter";
import { ConsoleMailProvider } from "@core/provider/mail/console-mail-provider";
import { ResendMailProvider } from "@core/provider/mail/resend-mail-provider";

import {
  AppConfig,
  ICacheProvider,
  IHashProvider,
  IJwtProvider,
  ILoggerProvider,
  IStorageProvider,
  IQueueProvider,
  IEventBus,
  IContentCipher,
  IDatabaseStatusProvider,
  INodeExporterMetricsProvider,
  ICiProvider,
} from "@shared/provider";
import { AesGcmContentCipher } from "@core/provider/cipher/aes-gcm-content-cipher";
import { IWhatsAppGateway } from "@modules/devices/domain/provider/whatsapp-gateway.interface";
import { DisabledWhatsAppGateway } from "@modules/devices/infrastructure/provider/disabled-whatsapp.gateway";
import { ConnectorWhatsAppGateway } from "@modules/devices/infrastructure/provider/connector-whatsapp.gateway";

import {
  BcryptHashProvider,
  RedisCacheProvider,
  JsonWebTokenJwtProvider,
} from "@core/provider";
import { S3StorageProvider } from "@core/provider/storage/s3-storage-provider";
import { BullMQQueueProvider } from "@core/provider/queue/bullmq-queue-provider";
import { PrismaDatabaseStatusProvider } from "@core/database/prisma/prisma-database-status-provider";
import { NodeExporterMetricsProvider } from "@core/provider/metrics/node-exporter-metrics.provider";
import { GitHubActionsCiProvider } from "@core/provider/ci/github-actions-ci.provider";
import { RedisEventBus } from "@core/provider/event-bus/redis-event-bus";
import { PinoLoggerProvider } from "@core/provider/logger/pino-logger-provider";

// ── Modules ──
registerUserModule(container);
registerAuthModule(container);
registerAccountModule(container);
registerDevicesModule(container);
registerConversationsModule(container);
registerEventsModule(container);
registerMessagingModule(container);
registerRepliesModule(container);
registerWebhooksModule(container);
registerQueuesModule(container);
registerWhatsAppOfficialModule(container);
registerInstagramModule(container);
registerAlertsModule(container);

// ── Providers ──
container.registerSingleton<ICacheProvider>(
  DI_TOKENS.CacheProvider,
  RedisCacheProvider,
);
container.registerSingleton<IDatabaseStatusProvider>(
  DI_TOKENS.DatabaseStatusProvider,
  PrismaDatabaseStatusProvider,
);
container.registerSingleton<INodeExporterMetricsProvider>(
  DI_TOKENS.NodeExporterMetricsProvider,
  NodeExporterMetricsProvider,
);
container.registerSingleton<ICiProvider>(
  DI_TOKENS.CiProvider,
  GitHubActionsCiProvider,
);
container.registerSingleton<IHashProvider>(
  DI_TOKENS.HashProvider,
  BcryptHashProvider,
);
container.registerSingleton<IJwtProvider>(
  DI_TOKENS.JwtProvider,
  JsonWebTokenJwtProvider,
);
container.registerSingleton<IStorageProvider>(
  DI_TOKENS.StorageProvider,
  S3StorageProvider,
);
container.registerSingleton<IQueueProvider>(
  DI_TOKENS.QueueProvider,
  BullMQQueueProvider,
);
container.registerSingleton<IEventBus>(DI_TOKENS.EventBus, RedisEventBus);
container.registerSingleton<ILoggerProvider>(
  DI_TOKENS.LoggerProvider,
  PinoLoggerProvider,
);
container.registerSingleton<IErrorReporter>(
  DI_TOKENS.ErrorReporter,
  FacadeErrorReporter,
);
container.register(DI_TOKENS.RetryLater, { useValue: new RetryLater() });

// ── WhatsApp ──
container.register<IContentCipher>(DI_TOKENS.SecretCipher, {
  useValue: new AesGcmContentCipher(env.MESSAGE_ENCRYPTION_KEY),
});
// Without the official API there is no key, and nothing to seal either. Any
// other key here would be a mistake waiting to happen.
container.register<IContentCipher>(DI_TOKENS.CredentialsCipher, {
  useValue: new AesGcmContentCipher(
    env.OFFICIAL_CREDENTIALS_KEY ?? randomBytes(32).toString("base64"),
  ),
});
container.registerSingleton<IWhatsAppGateway>(
  DI_TOKENS.WhatsAppGateway,
  env.WHATSAPP_ENABLED ? ConnectorWhatsAppGateway : DisabledWhatsAppGateway,
);

// Use Resend when an API key is configured; fall back to the console provider
// in local/dev. ConsoleMailProvider throws in production as a safety net.
container.registerSingleton<IMailProvider>(
  DI_TOKENS.MailProvider,
  env.RESEND_API_KEY ? ResendMailProvider : ConsoleMailProvider,
);

// ── Config values ──
// The parsed env structurally satisfies the AppConfig domain port. The
// container is the composition root — the one place allowed to bridge the
// infrastructure config into application-layer consumers (R8 / B-C10).
container.register<AppConfig>(DI_TOKENS.AppConfig, { useValue: env });
container.register(DI_TOKENS.GoogleClientId, {
  useValue: env.GOOGLE_CLIENT_ID ?? "",
});
container.register(DI_TOKENS.FrontendUrl, { useValue: env.FRONTEND_URL });
container.register(DI_TOKENS.ApiVersion, {
  useValue: env.APP_VERSION ?? env.GIT_COMMIT ?? env.COMMIT_SHA ?? "unknown",
});
container.register(DI_TOKENS.ApiEnv, { useValue: env.NODE_ENV });

export { container };
export { DI_TOKENS } from "./tokens";
export type { DiToken } from "./tokens";
