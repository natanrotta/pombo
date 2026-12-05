import { randomUUID } from "node:crypto";
import {
  contactEmailTaken,
  contactPhoneTaken,
} from "@modules/contacts/application/service/contact-errors";
import {
  Contact,
  type ContactProps,
} from "@modules/contacts/domain/entity/contact.entity";
import type {
  ContactBulkTagAction,
  ContactChanges,
  ContactFilter,
  ContactPage,
  CreateContactData,
  IContactsRepository,
} from "@modules/contacts/domain/repository/contacts-repository.interface";
import type { InMemoryTagsRepository } from "./in-memory-tags.repository";

type Row = Omit<ContactProps, "tags"> & { tagIds: string[] };

/**
 * In-memory contacts for specs, with the database's rules: one live contact
 * per e-mail and per phone in an account, and a phone that only a deleted
 * contact holds goes to whom asks for it. The search is a plain substring.
 */
export class InMemoryContactsRepository implements IContactsRepository {
  readonly rows = new Map<string, Row>();
  private clock = Date.UTC(2026, 0, 1);

  constructor(private readonly tags: InMemoryTagsRepository) {
    tags.countOf = (tagId) =>
      [...this.rows.values()].filter(
        (row) => !row.deletedAt && row.tagIds.includes(tagId),
      ).length;
  }

  private toEntity(row: Row): Contact {
    const tags = [...this.tags.rows.values()]
      .filter((tag) => row.tagIds.includes(tag.id))
      .map(({ id, label, color }) => ({ id, label, color }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return new Contact({ ...row, tags });
  }

  private live(accountId: string): Row[] {
    return [...this.rows.values()].filter(
      (row) => row.accountId === accountId && !row.deletedAt,
    );
  }

  private assertFree(row: Row): void {
    const others = this.live(row.accountId).filter(
      (other) => other.id !== row.id,
    );
    if (row.email && others.some((other) => other.email === row.email)) {
      throw contactEmailTaken();
    }
    if (
      row.phone &&
      others.some((other) => other.phone?.e164 === row.phone?.e164)
    ) {
      throw contactPhoneTaken();
    }
  }

  private releasePhone(row: Row): void {
    for (const other of this.rows.values()) {
      if (
        other.id !== row.id &&
        other.accountId === row.accountId &&
        other.deletedAt &&
        row.phone &&
        other.phone?.e164 === row.phone.e164
      ) {
        other.phone = null;
      }
    }
  }

  async list(accountId: string, filter: ContactFilter): Promise<ContactPage> {
    const term = filter.search?.toLowerCase();
    const digits = term?.replace(/\D/g, "");
    const matching = this.live(accountId)
      .filter(
        (row) =>
          !term ||
          `${row.name} ${row.email ?? ""}`.toLowerCase().includes(term) ||
          (!!digits && !!row.phone?.e164.includes(digits)),
      )
      .filter(
        (row) =>
          !filter.tagIds ||
          (filter.tagMatch === "all"
            ? filter.tagIds.every((id) => row.tagIds.includes(id))
            : filter.tagIds.some((id) => row.tagIds.includes(id))),
      )
      .filter(
        (row) =>
          filter.email === "any" ||
          (filter.email === "with") === (row.email !== null),
      )
      .filter(
        (row) => !filter.createdFrom || row.createdAt >= filter.createdFrom,
      )
      .filter((row) => !filter.createdTo || row.createdAt <= filter.createdTo)
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          b.id.localeCompare(a.id),
      );
    const { after } = filter;
    const rest = after
      ? matching.filter(
          (row) =>
            row.createdAt < after.at ||
            (row.createdAt.getTime() === after.at.getTime() &&
              row.id < after.id),
        )
      : matching;
    const page = rest.slice(0, filter.limit);
    const last = page.at(-1);
    return {
      contacts: page.map((row) => this.toEntity(row)),
      next:
        rest.length > filter.limit && last
          ? { at: last.createdAt, id: last.id }
          : null,
      total: matching.length,
    };
  }

  async findById(accountId: string, id: string): Promise<Contact | null> {
    const row = this.live(accountId).find((other) => other.id === id);
    return row ? this.toEntity(row) : null;
  }

  async findForImport(
    accountId: string,
    email: string | null,
    e164: string | null,
  ): Promise<Contact | null> {
    const all = [...this.rows.values()].filter(
      (row) => row.accountId === accountId,
    );
    for (const deleted of [false, true]) {
      const pool = all.filter((row) => !!row.deletedAt === deleted);
      const found =
        (email && pool.find((row) => row.email === email)) ||
        (e164 && pool.find((row) => row.phone?.e164 === e164));
      if (found) return this.toEntity(found);
    }
    return null;
  }

  async create(data: CreateContactData): Promise<Contact> {
    this.clock += 60_000;
    const row: Row = {
      id: randomUUID(),
      accountId: data.accountId,
      name: data.name,
      nameSource: data.nameSource,
      email: data.email,
      phone: data.phone,
      tagIds: [...data.tagIds],
      source: data.source,
      deletedAt: null,
      createdAt: new Date(this.clock),
      updatedAt: new Date(this.clock),
    };
    this.assertFree(row);
    this.releasePhone(row);
    this.rows.set(row.id, row);
    return this.toEntity(row);
  }

  async update(
    accountId: string,
    id: string,
    changes: ContactChanges,
  ): Promise<Contact | null> {
    const current = this.rows.get(id);
    if (
      !current ||
      current.accountId !== accountId ||
      (current.deletedAt && !changes.revive)
    ) {
      return null;
    }
    const next: Row = {
      ...current,
      name: changes.name ?? current.name,
      nameSource: changes.nameSource ?? current.nameSource,
      email: changes.email === undefined ? current.email : changes.email,
      phone: changes.phone === undefined ? current.phone : changes.phone,
      tagIds: [
        ...new Set([
          ...(changes.tagIds ?? current.tagIds),
          ...(changes.addTagIds ?? []),
        ]),
      ],
      deletedAt: changes.revive ? null : current.deletedAt,
    };
    this.assertFree(next);
    this.releasePhone(next);
    this.rows.set(id, next);
    return this.toEntity(next);
  }

  async softDelete(accountId: string, id: string): Promise<boolean> {
    return (await this.bulkDelete(accountId, [id])) > 0;
  }

  async bulkDelete(accountId: string, ids: string[]): Promise<number> {
    const hit = this.live(accountId).filter((row) => ids.includes(row.id));
    for (const row of hit) row.deletedAt = new Date();
    return hit.length;
  }

  async bulkTag(
    accountId: string,
    ids: string[],
    action: ContactBulkTagAction,
    tagId: string,
  ): Promise<number> {
    const hit = this.live(accountId).filter((row) => ids.includes(row.id));
    if (action === "addTag") {
      for (const row of hit) {
        if (!row.tagIds.includes(tagId)) row.tagIds.push(tagId);
      }
      return hit.length;
    }
    const tagged = hit.filter((row) => row.tagIds.includes(tagId));
    for (const row of tagged) {
      row.tagIds = row.tagIds.filter((other) => other !== tagId);
    }
    return tagged.length;
  }
}
