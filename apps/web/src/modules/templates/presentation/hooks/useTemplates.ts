import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type { TemplateCatalog } from "@/modules/templates/domain/entities/Template";

const SYNC_POLL_MS = 2_000;

/** The templates of a device. Polled only while an import runs. */
export function useTemplates(deviceId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.templates.list(deviceId),
    queryFn: ({ signal }) => repositories.templates.list(deviceId, signal),
    enabled: enabled && Boolean(deviceId),
    refetchInterval: ({ state }) =>
      state.data?.sync?.status === "RUNNING" ? SYNC_POLL_MS : false,
  });
}

/** Imports the templates of a device from Meta. Progress comes with
 *  `useTemplates`. The device is a variable, and not from the closure: a running
 *  mutation gets the callbacks of the newest render, which can be about another
 *  device. */
export function useSyncTemplates() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (deviceId: string) => repositories.templates.sync(deviceId),
    onSuccess: async (sync, deviceId) => {
      const queryKey = queryKeys.templates.list(deviceId);
      // An answer from before the import would stop the polling.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<TemplateCatalog>(
        queryKey,
        (catalog) => catalog && { ...catalog, sync },
      );
      return queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) => handleError(error),
  });
}
