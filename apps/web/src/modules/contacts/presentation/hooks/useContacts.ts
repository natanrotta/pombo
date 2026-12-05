import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  MAX_CONTACTS_PER_BATCH,
  type ContactBulkAction,
} from "@pingo/shared-types";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type {
  ContactFilter,
  CreateContactInput,
  UpdateContactInput,
} from "@/modules/contacts/domain/entities/Contact";
import { batchesOf } from "@/modules/contacts/presentation/utils/batches";
import { toListQuery } from "@/modules/contacts/presentation/utils/contactFilters";

/** The contacts that match the filter, the newest first, a page at a time. */
export function useContactsList(filter: ContactFilter, enabled = true) {
  return useInfiniteQuery({
    queryKey: queryKeys.contacts.list(filter),
    queryFn: ({ pageParam, signal }) =>
      repositories.contacts.list(toListQuery(filter, pageParam), signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled,
    // Typing or changing a filter keeps the rows on screen until the answer.
    placeholderData: keepPreviousData,
  });
}

/** A change of contacts moves the counts of the tags too. Not awaited by the
 *  mutations: with many pages loaded the refetch is slow, and the change
 *  itself is already done. */
function useRefreshContacts() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.contacts.lists() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tags.list() }),
    ]);
}

/** No `onError`: the drawer says a refusal beside its field, or in a toast
 *  (`contactErrorOf`). */
export function useCreateContact() {
  const refresh = useRefreshContacts();
  return useMutation({
    mutationFn: (input: CreateContactInput) =>
      repositories.contacts.create(input),
    onSuccess: () => {
      void refresh();
    },
  });
}

/** No `onError`: the drawer owns it, like `useCreateContact`. */
export function useUpdateContact() {
  const refresh = useRefreshContacts();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateContactInput }) =>
      repositories.contacts.update(id, input),
    onSuccess: () => {
      void refresh();
    },
  });
}

export function useDeleteContact() {
  const refresh = useRefreshContacts();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (id: string) => repositories.contacts.delete(id),
    onSuccess: () => {
      void refresh();
    },
    onError: (error) => handleError(error),
  });
}

export interface BulkContactsVariables {
  contactIds: string[];
  action: ContactBulkAction;
  tagId?: string;
}

/** One action on many contacts, in runs of the most the API takes at once.
 *  Answers how many it reached. */
export function useBulkContacts() {
  const refresh = useRefreshContacts();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: async ({ contactIds, action, tagId }: BulkContactsVariables) => {
      let affected = 0;
      for (const run of batchesOf(contactIds, MAX_CONTACTS_PER_BATCH)) {
        const result = await repositories.contacts.bulk({
          contactIds: run,
          action,
          ...(tagId ? { tagId } : {}),
        });
        affected += result.affected;
      }
      return affected;
    },
    // Also after a failure: an earlier run may have gone through.
    onSettled: () => {
      void refresh();
    },
    onError: (error) => handleError(error),
  });
}
