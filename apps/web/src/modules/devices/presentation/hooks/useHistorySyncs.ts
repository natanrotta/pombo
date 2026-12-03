import { useCallback, useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";
import type {
  HistorySync,
  HistorySyncProgress,
  HistorySyncStatus,
} from "@/modules/devices/domain/entities/Device";

const ACTIVE: readonly HistorySyncStatus[] = ["QUEUED", "RUNNING"];

export const isActiveHistorySync = (sync: Pick<HistorySync, "status">) =>
  ACTIVE.includes(sync.status);

const KEY = queryKeys.devices.activeHistorySyncs();

/** Puts one import in the list, in its place, or first when it is new. */
function upsert(syncs: HistorySync[] | undefined, sync: HistorySync) {
  const list = syncs ?? [];
  return list.some((item) => item.id === sync.id)
    ? list.map((item) => (item.id === sync.id ? sync : item))
    : [sync, ...list];
}

/**
 * The imports of the account that are moving, and those that ended while the
 * widget watched (until it lets them go): the server lists only the active
 * ones, so an ended one is kept from what the cache already had.
 */
async function readSyncs(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<HistorySync[]> {
  const active = await repositories.devices.listHistorySyncs(
    { active: true },
    signal,
  );
  const ids = new Set(active.map((sync) => sync.id));
  const ended = (queryClient.getQueryData<HistorySync[]>(KEY) ?? []).filter(
    (sync) => !ids.has(sync.id) && !isActiveHistorySync(sync),
  );
  return [...active, ...ended];
}

const syncsQuery = (queryClient: QueryClient) => ({
  queryKey: KEY,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    readSyncs(queryClient, signal),
  // The live stream keeps it: a read only on a resync.
  staleTime: Infinity,
  refetchOnWindowFocus: false,
});

/**
 * The imports of WhatsApp Web history, kept current by the live stream: each
 * `history_sync.progress` carries its numbers, so no read follows it. One the
 * list does not know yet (started in another tab, or at pairing) is read.
 */
export function useHistorySyncs() {
  const queryClient = useQueryClient();
  const query = useQuery(syncsQuery(queryClient));

  useLiveEvents({
    onEvent: (event) => {
      if (event.type !== "history_sync.progress" || !event.historySync) return;
      const progress: HistorySyncProgress = event.historySync;
      const known = queryClient
        .getQueryData<HistorySync[]>(KEY)
        ?.find((sync) => sync.id === progress.id);
      if (!known) {
        // Ended before this tab heard of it: nothing to show.
        if (!isActiveHistorySync(progress)) return;
        void queryClient.invalidateQueries({ queryKey: KEY });
        return;
      }
      queryClient.setQueryData<HistorySync[]>(KEY, (syncs) =>
        upsert(syncs, { ...known, ...progress }),
      );
    },
    onResync: () => void queryClient.invalidateQueries({ queryKey: KEY }),
  });

  /** The widget lets an ended import go. */
  const dismiss = useCallback(
    (id: string) =>
      queryClient.setQueryData<HistorySync[]>(KEY, (syncs) =>
        syncs?.filter((sync) => sync.id !== id),
      ),
    [queryClient],
  );

  return { syncs: query.data ?? [], dismiss };
}

/** The import of one device that is moving, if any (from the shared cache). */
export function useDeviceHistorySync(deviceId: string) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    ...syncsQuery(queryClient),
    select: (syncs: HistorySync[]) =>
      syncs.find(
        (sync) => sync.deviceId === deviceId && isActiveHistorySync(sync),
      ) ?? null,
  });
  return data ?? null;
}

/** "Sincronizar agora": the import shows in the widget at once. */
export function useStartHistorySync() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (deviceId: string) =>
      repositories.devices.startHistorySync(deviceId),
    onSuccess: (sync) =>
      queryClient.setQueryData<HistorySync[]>(KEY, (syncs) =>
        upsert(syncs, sync),
      ),
    onError: (error) => handleError(error),
  });
}

export function useCancelHistorySync() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (syncId: string) =>
      repositories.devices.cancelHistorySync(syncId),
    onSuccess: (sync) =>
      queryClient.setQueryData<HistorySync[]>(KEY, (syncs) =>
        upsert(syncs, sync),
      ),
    onError: (error) => handleError(error),
  });
}

/** Whether the widget is shrunk to its pill: kept across a reload. */
export function useHistorySyncMinimized(): [boolean, (next: boolean) => void] {
  const [isMinimized, setMinimized] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.historySyncMinimized) === "1";
    } catch {
      return false;
    }
  });
  const persist = useCallback((next: boolean) => {
    setMinimized(next);
    try {
      if (next) localStorage.setItem(STORAGE_KEYS.historySyncMinimized, "1");
      else localStorage.removeItem(STORAGE_KEYS.historySyncMinimized);
    } catch {
      // Blocked storage: it simply won't survive a reload.
    }
  }, []);
  return [isMinimized, persist];
}
