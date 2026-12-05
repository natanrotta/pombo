import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type {
  CreateTagInput,
  UpdateTagInput,
} from "@/modules/contacts/domain/entities/Contact";

/** Every tag of the account, with how many contacts have it. */
export function useTags(enabled = true) {
  return useQuery({
    queryKey: queryKeys.tags.list(),
    queryFn: ({ signal }) => repositories.tags.list(signal),
    enabled,
  });
}

/** No `onError`: the tags drawer says a taken label in place
 *  (`tagErrorKey`), anything else in a toast. */
export function useCreateTag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTagInput) => repositories.tags.create(input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.tags.list() }),
  });
}

/** No `onError`: the drawer owns it, like `useCreateTag`. The rows of the
 *  list carry the tag's label and color, so they are read again. */
export function useUpdateTag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTagInput }) =>
      repositories.tags.update(id, input),
    // The tags are one short read; the lists of contacts may be many pages,
    // so they are not awaited.
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.contacts.lists(),
      });
      return queryClient.invalidateQueries({ queryKey: queryKeys.tags.list() });
    },
  });
}

/** The tag leaves every contact, and the lists filtered by it. */
export function useDeleteTag() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (id: string) => repositories.tags.delete(id),
    // The tags are one short read; the lists of contacts may be many pages,
    // so they are not awaited.
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.contacts.lists(),
      });
      return queryClient.invalidateQueries({ queryKey: queryKeys.tags.list() });
    },
    onError: (error) => handleError(error),
  });
}
