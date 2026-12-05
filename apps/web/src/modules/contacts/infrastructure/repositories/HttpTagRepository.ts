import { httpClient } from "@/core/http/httpClient";
import type { TagRepository } from "@/modules/contacts/domain/repositories/TagRepository";
import type {
  CreateTagInput,
  Tag,
  TagWithCount,
  UpdateTagInput,
} from "@/modules/contacts/domain/entities/Contact";

export class HttpTagRepository implements TagRepository {
  list(signal?: AbortSignal): Promise<TagWithCount[]> {
    return httpClient.get<never, TagWithCount[]>("/tags", { signal });
  }

  create(input: CreateTagInput): Promise<Tag> {
    return httpClient.post<CreateTagInput, Tag>("/tags", input);
  }

  update(id: string, input: UpdateTagInput): Promise<Tag> {
    return httpClient.patch<UpdateTagInput, Tag>(`/tags/${id}`, input);
  }

  delete(id: string): Promise<void> {
    return httpClient.delete<never, void>(`/tags/${id}`);
  }
}
