import { IHashProvider } from "@shared/provider/hash-provider.interface";
import { IJwtProvider } from "@shared/provider/jwt-provider.interface";
import { ICacheProvider } from "@shared/provider/cache-provider.interface";
import { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { IQueueProvider } from "@shared/provider/queue-provider.interface";
import { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import type { IErrorReporter } from "@shared/provider/error-reporter.interface";
import { IMailProvider } from "@shared/provider/mail-provider.interface";
import { IDatabaseStatusProvider } from "@shared/provider/database-status-provider.interface";
import { INodeExporterMetricsProvider } from "@shared/provider/node-exporter-metrics-provider.interface";
import { IContentCipher } from "@shared/provider/content-cipher.interface";
import { AppConfig } from "@shared/provider/app-config.interface";

type MockOf<T> = {
  [K in keyof T]: T[K] extends (...args: any[]) => any
    ? ReturnType<typeof vi.fn>
    : T[K];
};

export function mockHashProvider(): MockOf<IHashProvider> {
  return {
    hash: vi.fn(),
    compare: vi.fn(),
  };
}

export function mockJwtProvider(): MockOf<IJwtProvider> {
  return {
    sign: vi.fn(),
    verify: vi.fn(),
    generateRefreshToken: vi.fn(),
    hashRefreshToken: vi.fn((raw: string) => `hashed-${raw}`),
    generateTokenPair: vi.fn(),
    issueRefreshCredential: vi.fn(),
    signScoped: vi.fn(),
  };
}

export function mockCacheProvider(): MockOf<ICacheProvider> & {
  isAvailable: ReturnType<typeof vi.fn>;
} {
  return {
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
    exists: vi.fn(),
    increment: vi.fn(),
    isAvailable: vi.fn().mockReturnValue(true),
    getStatus: vi.fn().mockResolvedValue({ reachable: true }),
    disconnect: vi.fn(),
  };
}

export function mockStorageProvider(): MockOf<IStorageProvider> {
  return {
    isConfigured: vi.fn().mockReturnValue(true),
    checkHealth: vi
      .fn()
      .mockResolvedValue({ configured: true, reachable: true }),
    upload: vi.fn(),
    uploadStream: vi.fn(),
    copy: vi.fn(),
    delete: vi.fn(),
    stat: vi.fn(),
    deletePrefix: vi.fn(),
    getSignedUrl: vi.fn(),
    getBuffer: vi.fn(),
    getPresignedPutUrl: vi.fn(),
    getDownloadStream: vi.fn(),
  };
}

export function mockQueueProvider(): MockOf<IQueueProvider> {
  return {
    register: vi.fn(),
    registrations: vi.fn().mockReturnValue([]),
    startWorkers: vi.fn(),
    add: vi.fn(),
    addMissing: vi.fn(),
    announce: vi.fn(),
    listFailed: vi.fn().mockResolvedValue([]),
    forgetFailed: vi.fn(),
    getStatuses: vi.fn().mockResolvedValue([]),
    shutdown: vi.fn(),
  };
}

export function mockDatabaseStatusProvider(): MockOf<IDatabaseStatusProvider> {
  return {
    getStatus: vi.fn().mockResolvedValue({ reachable: true }),
  };
}

export function mockNodeExporterMetricsProvider(): MockOf<INodeExporterMetricsProvider> {
  return {
    fetchHost: vi.fn().mockResolvedValue({ reachable: false }),
    fetchApp: vi.fn().mockResolvedValue({ reachable: false }),
    fetchData: vi.fn().mockResolvedValue({ reachable: false }),
  };
}

export function mockLoggerProvider(): MockOf<ILoggerProvider> {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };
}

export function mockErrorReporter(): MockOf<IErrorReporter> {
  return { report: vi.fn() };
}

export function mockMailProvider(): MockOf<IMailProvider> {
  return {
    send: vi.fn(),
  };
}

/** Readable "encryption": still bound to its context, so a spec catches a value
 *  opened with the wrong one. */
export function fakeContentCipher(): IContentCipher {
  return {
    seal: (context, plaintext) => `sealed:${context}:${plaintext}`,
    open: (context, value) =>
      value.startsWith(`sealed:${context}:`)
        ? value.slice(`sealed:${context}:`.length)
        : null,
    fingerprint: (value) => `hash:${value}`,
  };
}

/**
 * Plain-value AppConfig for constructing SUTs that inject the config port.
 * Defaults mirror the dev env defaults; override per-test as needed.
 */
export function mockAppConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    FRONTEND_URL: "http://localhost:3000",
    PASSWORD_RESET_TOKEN_TTL_MINUTES: 60,
    EMAIL_VERIFICATION_PIN_TTL_MINUTES: 15,
    ALERT_DISCONNECTED_MINUTES: 5,
    WHATSAPP_ENABLED: false,
    CONNECTOR_URL: "http://connector.test",
    CONNECTOR_TOKEN: "connector-token",
    PROCESS_ROLE: "all",
    OUTBOX_TTL_HOURS: 24,
    FIRST_CONTACTS_PER_DAY: 5,
    DISCONNECT_DEBOUNCE_MS: 30000,
    WEBHOOK_TIMEOUT_MS: 5000,
    WEBHOOK_MAX_ATTEMPTS: 4,
    WEBHOOK_RETRY_BASE_DELAY_MS: 1000,
    WHATSAPP_OFFICIAL_ENABLED: false,
    INSTAGRAM_ENABLED: true,
    META_GRAPH_API_VERSION: "v27.0",
    API_PUBLIC_URL: "https://api.test",
    CACHE_ENTITY_TTL_SECONDS: 60,
    CACHE_API_TOKEN_TTL_SECONDS: 60,
    ...overrides,
  };
}
