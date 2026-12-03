import type {
  ApiToken,
  ApiUsage,
  CreateApiTokenInput,
  CreatedApiToken,
} from "@/modules/account/domain/entities/ApiToken";

export interface AccountRepository {
  /** The account's active tokens. */
  listApiTokens(signal?: AbortSignal): Promise<ApiToken[]>;
  /** The clear token is returned exactly once. */
  createApiToken(input: CreateApiTokenInput): Promise<CreatedApiToken>;
  revokeApiToken(id: string): Promise<void>;
  /** The requests the tokens made in the last 24 hours, hour by hour. */
  getApiUsage(signal?: AbortSignal): Promise<ApiUsage>;
}
