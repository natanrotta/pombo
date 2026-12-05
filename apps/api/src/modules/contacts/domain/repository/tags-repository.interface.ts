import type { TagColor } from "@pingo/shared-types";
import type { Tag, TagWithCount } from "../entity/tag.entity";

/** A label is one tag's per account, whatever its case (409
 *  `TAG_LABEL_TAKEN`). */
export interface ITagsRepository {
  /** By label. */
  list(accountId: string): Promise<TagWithCount[]>;
  /** The ones the account has, of the ids given. */
  findByIds(accountId: string, ids: string[]): Promise<Tag[]>;
  create(
    accountId: string,
    data: { label: string; color: TagColor },
  ): Promise<Tag>;
  update(
    accountId: string,
    id: string,
    changes: { label?: string; color?: TagColor },
  ): Promise<Tag | null>;
  /** Takes it off every contact. */
  delete(accountId: string, id: string): Promise<boolean>;
  /** The tags with these labels, whatever their case; the first `maxNew`
   *  missing ones are created with `color`, the others are left out. */
  findOrCreateByLabels(
    accountId: string,
    labels: string[],
    color: TagColor,
    maxNew: number,
  ): Promise<Tag[]>;
}
