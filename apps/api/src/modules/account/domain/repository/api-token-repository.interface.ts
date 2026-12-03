import type { ApiTokenScope } from "@pingo/shared-types";
import { ApiToken } from "../entity/api-token.entity";
import type { ApiTokenRecipientRule } from "../value-object/recipient-rule";

export interface CreateApiTokenData {
  accountId: string;
  name: string;
  scopes: ApiTokenScope[];
  deviceIds: string[];
  allowedRecipients: string[];
  recipientRule: ApiTokenRecipientRule;
  allowMediaUrls: boolean;
  tokenHash: string;
  tokenPrefix: string;
  createdByUserId: string;
}

export interface IApiTokenRepository {
  // ── Tenant-scoped ───────────────────────────────────────────────────────
  /** The active tokens, newest first. */
  list(accountId: string): Promise<ApiToken[]>;
  create(data: CreateApiTokenData): Promise<ApiToken>;
  /** Returns the hash, so the caller can evict it from the cache; null when
   *  there is no such active token. */
  revoke(accountId: string, id: string): Promise<string | null>;

  // ── Authentication (the token is what identifies the account) ────────────
  /** null for an unknown or revoked token: the caller cannot tell them apart. */
  findActiveByHash(tokenHash: string): Promise<ApiToken | null>;
  touchLastUsed(tokenId: string): Promise<void>;
}
