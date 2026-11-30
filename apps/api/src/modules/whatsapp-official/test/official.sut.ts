import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { mockAppConfig, mockLoggerProvider } from "@test/mocks";
import { FakeMetaCloudApi } from "./fake-meta-cloud-api";
import { mockOfficialAccountsRepository } from "./mock-official.repositories";

/** What almost every use case here needs, with the real `OfficialMetaService`. */
export function makeOfficialContext(overrides: Partial<AppConfig> = {}) {
  const config = mockAppConfig({
    WHATSAPP_OFFICIAL_ENABLED: true,
    META_APP_ID: "app-1",
    META_APP_SECRET: "app-secret",
    META_WEBHOOK_VERIFY_TOKEN: "verify-token",
    ...overrides,
  });
  const accounts = mockOfficialAccountsRepository();
  const logger = mockLoggerProvider();
  return {
    config,
    accounts,
    logger,
    meta: new FakeMetaCloudApi(),
    official: new OfficialMetaService(accounts, config, logger),
  };
}

/** Everything that was logged, to look for what must not be there. */
export const loggedText = (
  logger: ReturnType<typeof mockLoggerProvider>,
): string =>
  JSON.stringify(
    Object.values(logger).flatMap((method) => method.mock.calls as unknown[]),
  );
