import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type { AccountTemplateCatalog } from "@/modules/templates/domain/entities/Template";

/** The templates of a device. */
export function useTemplates(deviceId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.templates.list(deviceId),
    queryFn: ({ signal }) => repositories.templates.list(deviceId, signal),
    enabled: enabled && Boolean(deviceId),
  });
}

/** The templates of every official device, or of the WABA of one, with their
 *  sends. */
export function useAccountTemplates(deviceId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.templates.account(deviceId),
    queryFn: ({ signal }) =>
      repositories.templates.listForAccount(deviceId, signal),
    enabled,
  });
}

/** Imports the templates from Meta: of the WABA of one device, or of every
 *  one. The request answers when the import ended. The device is a variable,
 *  and not from the closure: a running mutation gets the callbacks of the
 *  newest render, which can be about another filter. */
export function useSyncAccountTemplates() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (deviceId: string | null) =>
      repositories.templates.syncAccount(deviceId),
    onSuccess: async (sync, deviceId) => {
      const queryKey = queryKeys.templates.account(deviceId);
      // An answer from before the import would hide its result.
      await queryClient.cancelQueries({ queryKey });
      if (sync) {
        queryClient.setQueryData<AccountTemplateCatalog>(
          queryKey,
          (catalog) => catalog && { ...catalog, sync },
        );
      }
      // The other views have the same WABAs.
      return queryClient.invalidateQueries({
        queryKey: queryKeys.templates.all,
      });
    },
    onError: (error) => handleError(error),
  });
}
