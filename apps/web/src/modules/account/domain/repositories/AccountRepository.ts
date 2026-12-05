import type {
  ApiToken,
  CreateApiTokenInput,
  CreatedApiToken,
} from "@/modules/account/domain/entities/ApiToken";

export interface AccountRepository {
  /** The account's active tokens. */
  listApiTokens(signal?: AbortSignal): Promise<ApiToken[]>;
  /** The clear token is returned exactly once. */
  createApiToken(input: CreateApiTokenInput): Promise<CreatedApiToken>;
  revokeApiToken(id: string): Promise<void>;
  /** Resolves when the API answers its public health check. */
  checkHealth(signal?: AbortSignal): Promise<void>;
}
