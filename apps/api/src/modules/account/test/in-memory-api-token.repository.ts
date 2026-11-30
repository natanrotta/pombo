import { randomUUID } from "node:crypto";
import { ApiToken } from "@modules/account/domain/entity/api-token.entity";
import type {
  CreateApiTokenData,
  IApiTokenRepository,
} from "@modules/account/domain/repository/api-token-repository.interface";

interface StoredToken {
  entity: ApiToken;
  data: CreateApiTokenData;
  revoked: boolean;
}

/** In-memory tokens for specs. A revoked one is invisible everywhere, as in the
 *  database. */
export class InMemoryApiTokenRepository implements IApiTokenRepository {
  readonly touched: string[] = [];
  private readonly tokens = new Map<string, StoredToken>();

  private active(): StoredToken[] {
    return [...this.tokens.values()].filter((token) => !token.revoked);
  }

  async list(accountId: string): Promise<ApiToken[]> {
    return this.active()
      .filter((token) => token.data.accountId === accountId)
      .map((token) => token.entity)
      .reverse();
  }

  async create(data: CreateApiTokenData): Promise<ApiToken> {
    const entity = new ApiToken({
      ...data,
      id: randomUUID(),
      lastUsedAt: null,
      createdAt: new Date("2025-01-01"),
    });
    this.tokens.set(entity.id, { entity, data, revoked: false });
    return entity;
  }

  async revoke(accountId: string, id: string): Promise<string | null> {
    const token = this.tokens.get(id);
    if (!token || token.revoked || token.data.accountId !== accountId) {
      return null;
    }
    token.revoked = true;
    return token.data.tokenHash;
  }

  async findActiveByHash(tokenHash: string): Promise<ApiToken | null> {
    return (
      this.active().find((token) => token.data.tokenHash === tokenHash)
        ?.entity ?? null
    );
  }

  async touchLastUsed(tokenId: string): Promise<void> {
    this.touched.push(tokenId);
  }
}
