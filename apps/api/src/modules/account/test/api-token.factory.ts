import {
  ApiToken,
  type ApiTokenProps,
} from "@modules/account/domain/entity/api-token.entity";
import type { CreateApiTokenData } from "@modules/account/domain/repository/api-token-repository.interface";

export const makeApiToken = (
  overrides: Partial<ApiTokenProps> = {},
): ApiToken =>
  new ApiToken({
    id: "token-1",
    accountId: "account-1",
    name: "Agent",
    scopes: ["read"],
    deviceIds: [],
    allowedRecipients: [],
    recipientRule: "anyone",
    allowMediaUrls: false,
    tokenPrefix: "pgo_abcd…wxyz",
    lastUsedAt: null,
    createdAt: new Date("2025-01-01"),
    ...overrides,
  });

/** What `IApiTokenRepository.create` takes. */
export const makeApiTokenData = (
  overrides: Partial<CreateApiTokenData> = {},
): CreateApiTokenData => ({
  accountId: "a",
  name: "Agent",
  scopes: ["read"],
  deviceIds: [],
  allowedRecipients: [],
  recipientRule: "anyone",
  allowMediaUrls: false,
  tokenHash: "hash",
  tokenPrefix: "pgo_…",
  createdByUserId: "u",
  ...overrides,
});
