import type {
  CreateTagInput,
  Tag,
  TagWithCount,
  UpdateTagInput,
} from "@/modules/contacts/domain/entities/Contact";

export interface TagRepository {
  /** Every tag of the account, with how many contacts have it. */
  list(signal?: AbortSignal): Promise<TagWithCount[]>;
  create(input: CreateTagInput): Promise<Tag>;
  update(id: string, input: UpdateTagInput): Promise<Tag>;
  /** Deletes it for good, taking it off every contact. */
  delete(id: string): Promise<void>;
}
