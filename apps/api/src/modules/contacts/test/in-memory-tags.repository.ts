import { randomUUID } from "node:crypto";
import type { TagColor } from "@pingo/shared-types";
import { tagLabelTaken } from "@modules/contacts/application/service/contact-errors";
import {
  Tag,
  type TagProps,
  type TagWithCount,
} from "@modules/contacts/domain/entity/tag.entity";
import type { ITagsRepository } from "@modules/contacts/domain/repository/tags-repository.interface";

/** In-memory tags for specs, with the label unique per account whatever its
 *  case. `countOf` stands for the contacts that have each one. */
export class InMemoryTagsRepository implements ITagsRepository {
  readonly rows = new Map<string, TagProps>();
  countOf: (tagId: string) => number = () => 0;

  seed(overrides: Partial<TagProps> = {}): Tag {
    const props: TagProps = {
      id: randomUUID(),
      accountId: "a",
      label: `Tag ${this.rows.size + 1}`,
      color: "blue",
      ...overrides,
    };
    this.rows.set(props.id, props);
    return new Tag(props);
  }

  private ofAccount(accountId: string): TagProps[] {
    return [...this.rows.values()].filter((row) => row.accountId === accountId);
  }

  private assertFree(accountId: string, label: string, id?: string): void {
    const taken = this.ofAccount(accountId).some(
      (row) => row.id !== id && row.label.toLowerCase() === label.toLowerCase(),
    );
    if (taken) throw tagLabelTaken();
  }

  async list(accountId: string): Promise<TagWithCount[]> {
    return this.ofAccount(accountId)
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((row) => ({
        tag: new Tag(row),
        contactCount: this.countOf(row.id),
      }));
  }

  async findByIds(accountId: string, ids: string[]): Promise<Tag[]> {
    return this.ofAccount(accountId)
      .filter((row) => ids.includes(row.id))
      .map((row) => new Tag(row));
  }

  async create(
    accountId: string,
    data: { label: string; color: TagColor },
  ): Promise<Tag> {
    this.assertFree(accountId, data.label);
    return this.seed({ ...data, accountId });
  }

  async update(
    accountId: string,
    id: string,
    changes: { label?: string; color?: TagColor },
  ): Promise<Tag | null> {
    const row = this.rows.get(id);
    if (!row || row.accountId !== accountId) return null;
    if (changes.label) this.assertFree(accountId, changes.label, id);
    Object.assign(row, changes);
    return new Tag(row);
  }

  async delete(accountId: string, id: string): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.accountId !== accountId) return false;
    return this.rows.delete(id);
  }

  async findOrCreateByLabels(
    accountId: string,
    labels: string[],
    color: TagColor,
    maxNew: number,
  ): Promise<Tag[]> {
    let created = 0;
    return labels.flatMap((label) => {
      const found = this.ofAccount(accountId).find(
        (row) => row.label.toLowerCase() === label.toLowerCase(),
      );
      if (found) return [new Tag(found)];
      if (created >= maxNew) return [];
      created += 1;
      return [this.seed({ accountId, label, color })];
    });
  }
}
