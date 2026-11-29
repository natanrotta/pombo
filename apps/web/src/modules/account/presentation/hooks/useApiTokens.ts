import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type { CreateApiTokenInput } from "@/modules/account/domain/entities/ApiToken";

/** The account's active API tokens. */
export function useApiTokens() {
  return useQuery({
    queryKey: queryKeys.account.apiTokens(),
    queryFn: ({ signal }) => repositories.account.listApiTokens(signal),
  });
}

/** The result carries the clear token: show it once and drop it. */
export function useCreateApiToken() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (input: CreateApiTokenInput) =>
      repositories.account.createApiToken(input),
    // The result is a secret: do not keep it in the mutation cache.
    gcTime: 0,
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.account.apiTokens(),
      }),
    onError: (error) => handleError(error),
  });
}

export function useRevokeApiToken() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (id: string) => repositories.account.revokeApiToken(id),
    // Also on an error: it may have been revoked elsewhere.
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.account.apiTokens(),
      }),
    onError: (error) => handleError(error),
  });
}
