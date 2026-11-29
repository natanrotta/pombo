import { injectable } from "tsyringe";
import type { DevUserListItemDTO } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { IDevUserRepository } from "@modules/auth/domain/repository/dev-user-repository.interface";

const MAX_USERS = 50;

@injectable()
export class PrismaDevUserRepository implements IDevUserRepository {
  async listActive(): Promise<DevUserListItemDTO[]> {
    try {
      const users = await prisma.user.findMany({
        where: {
          status: "ACTIVE",
          deleted_at: null,
          account: { deleted_at: null },
        },
        select: {
          id: true,
          name: true,
          email: true,
          avatar_url: true,
          account_id: true,
          account: { select: { name: true } },
        },
        orderBy: { created_at: "asc" },
        take: MAX_USERS,
      });
      return users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        accountId: user.account_id,
        accountName: user.account.name,
        avatarUrl: user.avatar_url,
      }));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
