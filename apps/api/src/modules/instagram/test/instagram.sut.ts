import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { mockAppConfig, mockLoggerProvider } from "@test/mocks";
import {
  mockInstagramAccountsRepository,
  mockInstagramGraphApi,
} from "./mock-instagram.repositories";

/** What almost every use case here needs, with the real `InstagramApiService`. */
export function makeInstagramContext(overrides: Partial<AppConfig> = {}) {
  const config = mockAppConfig({
    INSTAGRAM_ENABLED: true,
    META_APP_ID: "app-1",
    META_APP_SECRET: "app-secret",
    META_WEBHOOK_VERIFY_TOKEN: "verify-token",
    ...overrides,
  });
  const accounts = mockInstagramAccountsRepository();
  const logger = mockLoggerProvider();
  return {
    config,
    accounts,
    logger,
    graph: mockInstagramGraphApi(),
    instagram: new InstagramApiService(accounts, config, logger),
  };
}
