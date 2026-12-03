import { injectable } from "tsyringe";
import type { ApiTokenScope } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import type { api_token as PrismaApiToken } from "@generated/prisma/client";
import { ApiToken } from "@modules/account/domain/entity/api-token.entity";
import type {
  CreateApiTokenData,
  IApiTokenRepository,
} from "@modules/account/domain/repository/api-token-repository.interface";

@injectable()
export class PrismaApiTokenRepository implements IApiTokenRepository {
  private toEntity(row: PrismaApiToken): ApiToken {
    return new ApiToken({
      id: row.id,
      accountId: row.account_id,
      name: row.name,
      scopes: row.scopes as ApiTokenScope[],
      deviceIds: row.device_ids,
      allowedRecipients: row.allowed_recipients,
      recipientRule: row.recipient_rule,
      allowMediaUrls: row.allow_media_urls,
      tokenPrefix: row.token_prefix,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
    });
  }

  async list(accountId: string): Promise<ApiToken[]> {
    try {
      const rows = await prisma.api_token.findMany({
        where: { account_id: accountId, revoked_at: null },
        orderBy: { created_at: "desc" },
      });
      return rows.map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async create(data: CreateApiTokenData): Promise<ApiToken> {
    try {
      const row = await prisma.api_token.create({
        data: {
          account_id: data.accountId,
          name: data.name,
          scopes: data.scopes,
          device_ids: data.deviceIds,
          allowed_recipients: data.allowedRecipients,
          recipient_rule: data.recipientRule,
          allow_media_urls: data.allowMediaUrls,
          token_hash: data.tokenHash,
          token_prefix: data.tokenPrefix,
          created_by_user_id: data.createdByUserId,
        },
      });
      return this.toEntity(row);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async revoke(accountId: string, id: string): Promise<string | null> {
    try {
      const [row] = await prisma.api_token.updateManyAndReturn({
        where: { id, account_id: accountId, revoked_at: null },
        data: { revoked_at: new Date() },
        select: { token_hash: true },
      });
      return row?.token_hash ?? null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findActiveByHash(tokenHash: string): Promise<ApiToken | null> {
    try {
      const row = await prisma.api_token.findFirst({
        where: {
          token_hash: tokenHash,
          revoked_at: null,
          account: { deleted_at: null },
        },
      });
      return row ? this.toEntity(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async touchLastUsed(tokenId: string): Promise<void> {
    try {
      await prisma.api_token.update({
        where: { id: tokenId },
        data: { last_used_at: new Date() },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
