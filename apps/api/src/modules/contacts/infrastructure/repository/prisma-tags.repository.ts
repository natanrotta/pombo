import { injectable } from "tsyringe";
import type { TagColor } from "@pingo/shared-types";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma, type tag as PrismaTag } from "@generated/prisma/client";
import { tagLabelTaken } from "@modules/contacts/application/service/contact-errors";
import {
  Tag,
  type TagWithCount,
} from "@modules/contacts/domain/entity/tag.entity";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";

const isPrismaCode = (error: unknown, code: string): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

@injectable()
export class PrismaTagsRepository implements ITagsRepository {
  private toEntity(row: PrismaTag): Tag {
    return new Tag({
      id: row.id,
      accountId: row.account_id,
      label: row.label,
      color: row.color,
    });
  }

  async list(accountId: string): Promise<TagWithCount[]> {
    try {
      const rows = await prisma.tag.findMany({
        where: { account_id: accountId },
        orderBy: { label: "asc" },
        include: {
          _count: {
            select: { contacts: { where: { contact: { deleted_at: null } } } },
          },
        },
      });
      return rows.map((row) => ({
        tag: this.toEntity(row),
        contactCount: row._count.contacts,
      }));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findByIds(accountId: string, ids: string[]): Promise<Tag[]> {
    if (ids.length === 0) return [];
    try {
      const rows = await prisma.tag.findMany({
        where: { account_id: accountId, id: { in: ids } },
      });
      return rows.map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async create(
    accountId: string,
    data: { label: string; color: TagColor },
  ): Promise<Tag> {
    try {
      const row = await prisma.tag.create({
        data: { account_id: accountId, ...data },
      });
      return this.toEntity(row);
    } catch (error) {
      // `tag_label_key` is the only unique a new tag can break.
      if (isPrismaCode(error, "P2002")) throw tagLabelTaken();
      throw mapPrismaError(error);
    }
  }

  async update(
    accountId: string,
    id: string,
    changes: { label?: string; color?: TagColor },
  ): Promise<Tag | null> {
    try {
      const row = await prisma.tag.update({
        where: { id_account_id: { id, account_id: accountId } },
        data: changes,
      });
      return this.toEntity(row);
    } catch (error) {
      if (isPrismaCode(error, "P2025")) return null;
      if (isPrismaCode(error, "P2002")) throw tagLabelTaken();
      throw mapPrismaError(error);
    }
  }

  async delete(accountId: string, id: string): Promise<boolean> {
    try {
      const { count } = await prisma.tag.deleteMany({
        where: { id, account_id: accountId },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findOrCreateByLabels(
    accountId: string,
    labels: string[],
    color: TagColor,
    maxNew: number,
  ): Promise<Tag[]> {
    if (labels.length === 0) return [];
    const keys = labels.map((label) => label.toLowerCase());
    // The same expression as `tag_label_key`.
    const find = () => prisma.$queryRaw<PrismaTag[]>`
      SELECT * FROM tag
      WHERE account_id = ${accountId} AND lower(label) = ANY(${keys}::text[])`;
    try {
      const existing = await find();
      const have = new Set(existing.map((row) => row.label.toLowerCase()));
      const missing = labels
        .filter((label) => !have.has(label.toLowerCase()))
        .slice(0, maxNew);
      if (missing.length === 0)
        return existing.map((row) => this.toEntity(row));
      // Another import may create the same label meanwhile: theirs stays.
      await prisma.tag.createMany({
        data: missing.map((label) => ({ account_id: accountId, label, color })),
        skipDuplicates: true,
      });
      return (await find()).map((row) => this.toEntity(row));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
