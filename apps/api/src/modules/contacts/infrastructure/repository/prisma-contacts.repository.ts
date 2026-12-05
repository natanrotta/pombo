import { injectable } from "tsyringe";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { Prisma } from "@generated/prisma/client";
import {
  contactEmailTaken,
  contactPhoneTaken,
} from "@modules/contacts/application/service/contact-errors";
import { Contact } from "@modules/contacts/domain/entity/contact.entity";
import type {
  ContactBulkTagAction,
  ContactChanges,
  ContactFilter,
  ContactPage,
  CreateContactData,
  IContactsRepository,
} from "@modules/contacts/domain/repository/contacts-repository.interface";
import {
  type Phone,
  phoneFromE164,
} from "@modules/contacts/domain/value-object/phone";
import type { AppError } from "@shared/error";
import { containsPattern } from "@shared/util/search-terms";

const include = {
  phone: true,
  tags: { include: { tag: true } },
} satisfies Prisma.contactInclude;

type ContactRow = Prisma.contactGetPayload<{ include: typeof include }>;

/** A search typed as a number ("+55 (48) 9910") is also looked for in the
 *  phones, by its digits. */
const PHONE_LIKE = /^[\d\s+().-]+$/;

/** A search the client wrote can be made slow: it gives up instead of holding
 *  a connection. */
const bounded = <T>(
  query: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> =>
  prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout = '4s'`;
    return query(tx);
  });

const inOrderOf = <T extends { id: string }>(ids: string[], rows: T[]): T[] => {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
};

/** The uniques a contact's write can break, by the name the driver gives. */
const CONFLICTS: [string, () => AppError][] = [
  ["contact_email_key", contactEmailTaken],
  ["contact_phone_id_key", contactPhoneTaken],
  ["phone_account_id_owner_type_e164_key", contactPhoneTaken],
];

/** Which unique a write broke; any other is left to `mapPrismaError`. */
const uniqueConflict = (error: unknown): AppError | null => {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return null;
  }
  const meta = JSON.stringify(error.meta ?? {});
  return CONFLICTS.find(([name]) => meta.includes(name))?.[1]() ?? null;
};

@injectable()
export class PrismaContactsRepository implements IContactsRepository {
  private toEntity(row: ContactRow): Contact {
    return new Contact({
      id: row.id,
      accountId: row.account_id,
      name: row.name,
      nameSource: row.name_source,
      email: row.email,
      phone: row.phone ? phoneFromE164(row.phone.e164) : null,
      tags: row.tags
        .map(({ tag }) => ({ id: tag.id, label: tag.label, color: tag.color }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      source: row.source,
      deletedAt: row.deleted_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  private filterSql(accountId: string, filter: ContactFilter): Prisma.Sql {
    const { search, tagIds, tagMatch, email, createdFrom, createdTo } = filter;
    const term = search?.trim();
    const digits = term && PHONE_LIKE.test(term) ? term.replace(/\D/g, "") : "";
    // The trigrams of `contact_search_idx` and `phone_search_idx`: the same
    // expressions, the same fold.
    const matches = term
      ? Prisma.sql`AND (contact_search_text(c.name, c.email) LIKE ${containsPattern(term)}
          ${
            digits
              ? Prisma.sql`OR EXISTS (SELECT 1 FROM phone p
                  WHERE p.id = c.phone_id AND p.e164 LIKE ${containsPattern(digits)})`
              : Prisma.empty
          })`
      : Prisma.empty;
    const tags = !tagIds
      ? Prisma.empty
      : tagMatch === "all"
        ? Prisma.sql`AND (SELECT count(*) FROM contact_tag ct
            WHERE ct.contact_id = c.id AND ct.tag_id = ANY(${tagIds}::text[]))
            = ${tagIds.length}`
        : Prisma.sql`AND EXISTS (SELECT 1 FROM contact_tag ct
            WHERE ct.contact_id = c.id AND ct.tag_id = ANY(${tagIds}::text[]))`;
    return Prisma.sql`c.account_id = ${accountId}
      AND c.deleted_at IS NULL
      ${email === "with" ? Prisma.sql`AND c.email IS NOT NULL` : Prisma.empty}
      ${email === "without" ? Prisma.sql`AND c.email IS NULL` : Prisma.empty}
      ${createdFrom ? Prisma.sql`AND c.created_at >= ${createdFrom}` : Prisma.empty}
      ${createdTo ? Prisma.sql`AND c.created_at <= ${createdTo}` : Prisma.empty}
      ${tags}
      ${matches}`;
  }

  async list(accountId: string, filter: ContactFilter): Promise<ContactPage> {
    const where = this.filterSql(accountId, filter);
    const { after, limit } = filter;
    try {
      const [rows, [{ total }]] = await bounded((tx) =>
        Promise.all([
          // One more row tells whether there is another page.
          tx.$queryRaw<{ id: string; created_at: Date }[]>`
            SELECT c.id, c.created_at FROM contact c
            WHERE ${where}
              ${
                after
                  ? Prisma.sql`AND (c.created_at, c.id) < (${after.at}, ${after.id})`
                  : Prisma.empty
              }
            ORDER BY c.created_at DESC, c.id DESC
            LIMIT ${limit + 1}`,
          tx.$queryRaw<[{ total: number }]>`
            SELECT count(*)::int AS total FROM contact c WHERE ${where}`,
        ]),
      );
      const page = rows.slice(0, limit);
      const ids = page.map(({ id }) => id);
      const contacts =
        ids.length === 0
          ? []
          : await prisma.contact.findMany({
              where: { account_id: accountId, id: { in: ids } },
              include,
            });
      const last = page.at(-1);
      return {
        contacts: inOrderOf(ids, contacts).map((row) => this.toEntity(row)),
        next:
          rows.length > limit && last
            ? { at: last.created_at, id: last.id }
            : null,
        total,
      };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findById(accountId: string, id: string): Promise<Contact | null> {
    try {
      const row = await prisma.contact.findFirst({
        where: { id, account_id: accountId, deleted_at: null },
        include,
      });
      return row ? this.toEntity(row) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findForImport(
    accountId: string,
    email: string | null,
    e164: string | null,
  ): Promise<Contact | null> {
    const keys: Prisma.contactWhereInput[] = [
      ...(email ? [{ email }] : []),
      ...(e164
        ? [{ phone: { is: { e164, owner_type: "CONTACT" as const } } }]
        : []),
    ];
    try {
      for (const deleted of [false, true]) {
        for (const key of keys) {
          const row = await prisma.contact.findFirst({
            where: {
              ...key,
              account_id: accountId,
              deleted_at: deleted ? { not: null } : null,
            },
            orderBy: { deleted_at: "desc" },
            include,
          });
          if (row) return this.toEntity(row);
        }
      }
      return null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  /**
   * The phone row of `e164`, for `contactId` (null: a contact being created).
   * A live contact that has it keeps it (409); a deleted one loses it.
   */
  private async takePhone(
    tx: Prisma.TransactionClient,
    accountId: string,
    contactId: string | null,
    phone: Phone,
  ): Promise<string> {
    const existing = await tx.phone.findUnique({
      where: {
        account_id_owner_type_e164: {
          account_id: accountId,
          owner_type: "CONTACT",
          e164: phone.e164,
        },
      },
      include: { contact: { select: { id: true, deleted_at: true } } },
    });
    if (!existing) {
      const created = await tx.phone.create({
        data: {
          account_id: accountId,
          owner_type: "CONTACT",
          e164: phone.e164,
          country_code: phone.callingCode,
          national_number: phone.nationalNumber,
        },
      });
      return created.id;
    }
    const holder = existing.contact;
    if (holder && holder.id !== contactId) {
      if (!holder.deleted_at) throw contactPhoneTaken();
      await tx.contact.update({
        where: { id_account_id: { id: holder.id, account_id: accountId } },
        data: { phone_id: null },
      });
    }
    return existing.id;
  }

  async create(data: CreateContactData): Promise<Contact> {
    try {
      return await prisma.$transaction(async (tx) => {
        const phoneId = data.phone
          ? await this.takePhone(tx, data.accountId, null, data.phone)
          : null;
        const { id } = await tx.contact.create({
          data: {
            account_id: data.accountId,
            name: data.name,
            name_source: data.nameSource,
            email: data.email,
            phone_id: phoneId,
            source: data.source,
          },
          select: { id: true },
        });
        await this.addTags(tx, data.accountId, id, data.tagIds);
        return this.toEntity(
          await tx.contact.findUniqueOrThrow({ where: { id }, include }),
        );
      });
    } catch (error) {
      throw uniqueConflict(error) ?? mapPrismaError(error);
    }
  }

  private async addTags(
    tx: Prisma.TransactionClient,
    accountId: string,
    contactId: string,
    tagIds: string[],
  ): Promise<void> {
    if (tagIds.length === 0) return;
    await tx.contact_tag.createMany({
      data: tagIds.map((tagId) => ({
        account_id: accountId,
        contact_id: contactId,
        tag_id: tagId,
      })),
      skipDuplicates: true,
    });
  }

  async update(
    accountId: string,
    id: string,
    changes: ContactChanges,
  ): Promise<Contact | null> {
    try {
      return await prisma.$transaction(async (tx) => {
        // Locked: a delete cannot land between this read and the write.
        const [current] = await tx.$queryRaw<{ phone_id: string | null }[]>`
          SELECT phone_id FROM contact
          WHERE id = ${id} AND account_id = ${accountId}
            ${changes.revive ? Prisma.empty : Prisma.sql`AND deleted_at IS NULL`}
          FOR UPDATE`;
        if (!current) return null;

        let phoneId: string | null | undefined;
        if (changes.phone !== undefined) {
          phoneId = changes.phone
            ? await this.takePhone(tx, accountId, id, changes.phone)
            : null;
        }
        await tx.contact.update({
          where: { id_account_id: { id, account_id: accountId } },
          data: {
            name: changes.name,
            name_source: changes.nameSource,
            email: changes.email,
            phone_id: phoneId,
            ...(changes.revive
              ? { deleted_at: null, merged_into_id: null }
              : {}),
          },
        });
        // A number nobody has any more is not kept.
        if (
          phoneId !== undefined &&
          current.phone_id &&
          current.phone_id !== phoneId
        ) {
          await tx.phone.delete({ where: { id: current.phone_id } });
        }
        if (changes.tagIds) {
          await tx.contact_tag.deleteMany({
            where: {
              account_id: accountId,
              contact_id: id,
              tag_id: { notIn: changes.tagIds },
            },
          });
          await this.addTags(tx, accountId, id, changes.tagIds);
        }
        await this.addTags(tx, accountId, id, changes.addTagIds ?? []);
        return this.toEntity(
          await tx.contact.findUniqueOrThrow({ where: { id }, include }),
        );
      });
    } catch (error) {
      throw uniqueConflict(error) ?? mapPrismaError(error);
    }
  }

  async softDelete(accountId: string, id: string): Promise<boolean> {
    return (await this.bulkDelete(accountId, [id])) > 0;
  }

  async bulkDelete(accountId: string, ids: string[]): Promise<number> {
    try {
      const { count } = await prisma.contact.updateMany({
        where: { id: { in: ids }, account_id: accountId, deleted_at: null },
        data: { deleted_at: new Date() },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async bulkTag(
    accountId: string,
    ids: string[],
    action: ContactBulkTagAction,
    tagId: string,
  ): Promise<number> {
    try {
      if (action === "removeTag") {
        const { count } = await prisma.contact_tag.deleteMany({
          where: {
            account_id: accountId,
            tag_id: tagId,
            contact_id: { in: ids },
            contact: { deleted_at: null },
          },
        });
        return count;
      }
      const live = await prisma.contact.findMany({
        where: { id: { in: ids }, account_id: accountId, deleted_at: null },
        select: { id: true },
      });
      await prisma.contact_tag.createMany({
        data: live.map(({ id }) => ({
          account_id: accountId,
          contact_id: id,
          tag_id: tagId,
        })),
        skipDuplicates: true,
      });
      return live.length;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}
