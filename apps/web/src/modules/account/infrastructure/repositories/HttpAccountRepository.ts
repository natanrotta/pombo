import { httpClient } from "@/core/http/httpClient";
import type { AccountRepository } from "@/modules/account/domain/repositories/AccountRepository";
import type {
  ApiToken,
  ApiUsage,
  CreateApiTokenInput,
  CreatedApiToken,
} from "@/modules/account/domain/entities/ApiToken";

export class HttpAccountRepository implements AccountRepository {
  listApiTokens(signal?: AbortSignal): Promise<ApiToken[]> {
    return httpClient.get<never, ApiToken[]>("/account/api-tokens", { signal });
  }

  createApiToken(input: CreateApiTokenInput): Promise<CreatedApiToken> {
    return httpClient.post<CreateApiTokenInput, CreatedApiToken>(
      "/account/api-tokens",
      input,
    );
  }

  revokeApiToken(id: string): Promise<void> {
    return httpClient.delete<never, void>(`/account/api-tokens/${id}`);
  }

  getApiUsage(signal?: AbortSignal): Promise<ApiUsage> {
    return httpClient.get<never, ApiUsage>("/account/api-usage", { signal });
  }
}
