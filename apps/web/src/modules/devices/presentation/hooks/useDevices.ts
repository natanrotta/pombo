import { useCallback } from "react";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";
import type {
  CreateDeviceInput,
  Device,
  DeviceConnectionResult,
  DeviceRef,
  DeviceStatus,
  DeviceWebhookHook,
  UpdateDeviceWebhooksInput,
} from "@/modules/devices/domain/entities/Device";
import { isSettling } from "@/modules/devices/presentation/utils/deviceCapabilities";
import { isDeviceNameTaken } from "@/modules/devices/presentation/utils/deviceName";

/** WhatsApp rotates the pairing QR roughly every few seconds; poll to match. */
const QR_POLL_INTERVAL_MS = 3_000;

/** The connector changes a device by itself (a drop, a reconnection, a ban). */
const DEVICE_POLL_INTERVAL_MS = STALE_TIMES.volatile;

/** While a session connects or pairs, its status changes within seconds. */
const SETTLING_POLL_INTERVAL_MS = 3_000;

/** How long a pairing earns the close watch. A QR nobody reads, or a session
 *  stuck connecting, goes back to the slow poll after it. */
const SETTLING_WATCH_MS = 2 * 60_000;

/** Until the live events reach the web, the list polls: closely while a
 *  session settles (for its first two minutes, counted from the status change
 *  that started it), slowly otherwise. */
export function devicesPollInterval(
  devices: Device[] | undefined,
  now = Date.now(),
): number {
  const isFreshlySettling = (device: Device) =>
    isSettling(device) &&
    device.statusChangedAt !== null &&
    now - Date.parse(device.statusChangedAt) < SETTLING_WATCH_MS;
  return devices?.some(isFreshlySettling)
    ? SETTLING_POLL_INTERVAL_MS
    : DEVICE_POLL_INTERVAL_MS;
}

const DELETE_DEVICE_MUTATION_KEY = ["devices", "delete"] as const;

/** The device list (GET /devices). Small, non-paginated per account. */
export function useDevicesList() {
  // A poll during a delete would bring back the device that just left the list.
  const isDeleting =
    useIsMutating({ mutationKey: DELETE_DEVICE_MUTATION_KEY }) > 0;
  const queryClient = useQueryClient();
  // A new photo or profile name shows without waiting for the poll.
  useLiveEvents({
    onEvent: (event) => {
      if (event.type !== "device.updated" || isDeleting) return;
      void queryClient.invalidateQueries({
        queryKey: queryKeys.devices.list(),
      });
    },
  });
  return useQuery({
    queryKey: queryKeys.devices.list(),
    queryFn: ({ signal }) => repositories.devices.list(signal),
    refetchInterval: (query) =>
      isDeleting ? false : devicesPollInterval(query.state.data),
  });
}

/** While its profile is read again, a device changes within seconds. */
const REFRESHING_POLL_INTERVAL_MS = 3_000;

/** A single device's authoritative state (GET /devices/:id). Read again when
 *  the live stream says it changed (a new profile, a rename, a status); the
 *  poll stays for a stream that is down, closer while a refresh runs. */
export function useDeviceDetail(id: string) {
  const queryClient = useQueryClient();
  useLiveEvents(
    {
      onEvent: (event) => {
        if (event.type !== "device.updated" || event.deviceId !== id) return;
        void queryClient.invalidateQueries({
          queryKey: queryKeys.devices.detail(id),
        });
      },
    },
    Boolean(id),
  );
  return useQuery({
    queryKey: queryKeys.devices.detail(id),
    queryFn: ({ signal }) => repositories.devices.getById(id, signal),
    enabled: Boolean(id),
    refetchInterval: (query) =>
      query.state.data?.profile.refreshing
        ? REFRESHING_POLL_INTERVAL_MS
        : DEVICE_POLL_INTERVAL_MS,
  });
}

/** "Refresh device data": the device comes back with `profile.refreshing`
 *  and is put in the cache; the new profile arrives by `device.updated`. */
export function useRefreshDeviceProfile(id: string) {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: () => repositories.devices.refreshProfile(id),
    onSuccess: async (device) => {
      await queryClient.cancelQueries({
        queryKey: queryKeys.devices.detail(id),
      });
      queryClient.setQueryData(queryKeys.devices.detail(id), device);
      queryClient.setQueryData<Device[]>(queryKeys.devices.list(), (list) =>
        list?.map((item) => (item.id === device.id ? device : item)),
      );
    },
    onError: (error) => handleError(error),
  });
}

/** "Enviar imagem": the device comes back with its new `avatarUrl` and is
 *  put in the cache, on the page and in the list. */
export function useUploadDeviceAvatar(id: string) {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (file: File) => repositories.devices.uploadAvatar(id, file),
    onSuccess: (device) => {
      queryClient.setQueryData(queryKeys.devices.detail(id), device);
      queryClient.setQueryData<Device[]>(queryKeys.devices.list(), (list) =>
        list?.map((item) => (item.id === device.id ? device : item)),
      );
    },
    onError: (error) => handleError(error),
  });
}

export function useCreateDevice() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (input: CreateDeviceInput) =>
      repositories.devices.create(input),
    // The result carries the webhook secret: do not keep it in the cache.
    gcTime: 0,
    // Also after an error: it may have been created with no answer.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() }),
    onError: (error) => handleError(error),
  });
}

/** Pre-warms a device's detail cache (card hover/focus → detail page). */
export function usePrefetchDevice() {
  const queryClient = useQueryClient();
  return useCallback(
    (id: string) =>
      queryClient.prefetchQuery({
        queryKey: queryKeys.devices.detail(id),
        queryFn: ({ signal }) => repositories.devices.getById(id, signal),
      }),
    [queryClient],
  );
}

/** Refetches a device's detail and the list after an out-of-band change
 *  (e.g. the pairing QR reported CONNECTED). */
export function useRefreshDevice() {
  const queryClient = useQueryClient();
  return useCallback(
    (id: string) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.detail(id) });
      // A refetch during a delete would bring back the device that just left
      // the list; the delete refetches the list itself when it settles.
      if (queryClient.isMutating({ mutationKey: DELETE_DEVICE_MUTATION_KEY })) {
        return;
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() });
    },
    [queryClient],
  );
}

/** Re-inserts `id` (taken from `previous`) into `current` right after the
 *  devices that preceded it; no-op when it is already there or unknown. */
function restoreDevice(
  current: Device[],
  previous: Device[],
  id: string,
): Device[] {
  const position = previous.findIndex((device) => device.id === id);
  if (position === -1 || current.some((device) => device.id === id)) {
    return current;
  }
  const precedingIds = new Set(
    previous.slice(0, position).map((device) => device.id),
  );
  let insertAt = 0;
  current.forEach((device, index) => {
    if (precedingIds.has(device.id)) insertAt = index + 1;
  });
  return [
    ...current.slice(0, insertAt),
    previous[position],
    ...current.slice(insertAt),
  ];
}

/** Optimistic: the device leaves the list at once and comes back on failure. */
export function useDeleteDevice() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationKey: DELETE_DEVICE_MUTATION_KEY,
    mutationFn: (device: DeviceRef) => repositories.devices.delete(device),
    onMutate: async ({ id }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.devices.list() });
      const previous = queryClient.getQueryData<Device[]>(
        queryKeys.devices.list(),
      );
      queryClient.setQueryData<Device[]>(queryKeys.devices.list(), (devices) =>
        devices?.filter((device) => device.id !== id),
      );
      return { previous };
    },
    onError: (error, { id }, context) => {
      // Put back only the failed device: restoring the whole snapshot would
      // also resurrect a device another in-flight delete already removed.
      const previous = context?.previous;
      if (previous) {
        queryClient.setQueryData<Device[]>(
          queryKeys.devices.list(),
          (current) =>
            current ? restoreDevice(current, previous, id) : previous,
        );
      }
      handleError(error);
    },
    onSuccess: (_result, { id }) => {
      // Inactive only: an observer still mounted (the detail page navigating
      // away) would refetch a removed query and hit a 404.
      for (const queryKey of [
        queryKeys.devices.detail(id),
        queryKeys.devices.qr(id),
        queryKeys.devices.groups(id),
        queryKeys.devices.connectionLog(id),
        queryKeys.devices.webhookDeliveries(id),
        queryKeys.templates.list(id),
        // The lists also have its conversations.
        queryKeys.conversations.allChats(),
      ]) {
        queryClient.removeQueries({ queryKey, type: "inactive" });
      }
    },
    onSettled: () => {
      // Refetch only when the last overlapping delete settles: an earlier
      // refetch could bring back a device whose delete is still in flight.
      // (This mutation still counts as pending while its onSettled runs.)
      const pendingDeletes = queryClient.isMutating({
        mutationKey: DELETE_DEVICE_MUTATION_KEY,
      });
      if (pendingDeletes > 1) return;
      return queryClient.invalidateQueries({
        queryKey: queryKeys.devices.list(),
      });
    },
  });
}

export function useConnectDevice() {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (id: string) => repositories.devices.connect(id),
    onError: (error) => handleError(error),
  });
}

/** Writes the status the API answered into the open device at once, then
 *  refreshes it. Nothing changes before the answer: the screen never shows a
 *  state the connector did not confirm. */
function useApplyConfirmedStatus() {
  const queryClient = useQueryClient();
  const refreshDevice = useRefreshDevice();
  return useCallback(
    ({ id, status }: DeviceConnectionResult) => {
      queryClient.setQueryData<Device>(
        queryKeys.devices.detail(id),
        (device) =>
          device?.type === "WHATSAPP" ? { ...device, status } : device,
      );
      refreshDevice(id);
    },
    [queryClient, refreshDevice],
  );
}

/** Pauses the session: the pairing is kept. */
export function useDisconnectDevice() {
  const applyConfirmedStatus = useApplyConfirmedStatus();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (id: string) => repositories.devices.disconnect(id),
    onSuccess: applyConfirmedStatus,
    onError: (error) => handleError(error),
  });
}

/** Erases the pairing: the number must be paired again. */
export function useUnlinkDevice() {
  const applyConfirmedStatus = useApplyConfirmedStatus();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (id: string) => repositories.devices.unlink(id),
    onSuccess: applyConfirmedStatus,
    onError: (error) => handleError(error),
  });
}

/** The code typed on the phone, for who cannot scan the QR. */
export function useRequestPairingCode(id: string) {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (phone: string) =>
      repositories.devices.requestPairingCode(id, phone),
    onError: (error) => handleError(error),
  });
}

/** Every change of the connection in the last 90 days, newest first. */
export function useConnectionLog(id: string) {
  return useQuery({
    queryKey: queryKeys.devices.connectionLog(id),
    queryFn: ({ signal }) => repositories.devices.listConnectionLog(id, signal),
    staleTime: STALE_TIMES.volatile,
    refetchInterval: DEVICE_POLL_INTERVAL_MS,
  });
}

/** The webhooks that ran out of attempts. Polled with the device: the dot on
 *  its Webhooks tab says when one fails. */
export function useWebhookDeliveries(id: string) {
  return useQuery({
    queryKey: queryKeys.devices.webhookDeliveries(id),
    queryFn: ({ signal }) =>
      repositories.devices.listWebhookDeliveries(id, signal),
    staleTime: STALE_TIMES.volatile,
    refetchInterval: DEVICE_POLL_INTERVAL_MS,
  });
}

/** "Testar": a signed sample of one hook's event, sent once to its saved URL.
 *  The answer says what the receiver did; only a refusal of the API (a limit,
 *  a URL that is gone) is an error. */
export function useTestWebhook(id: string) {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (hook: DeviceWebhookHook) =>
      repositories.devices.testWebhook(id, hook),
    onError: (error) => handleError(error),
  });
}

export function useResendWebhookDelivery(id: string) {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (deliveryId: string) =>
      repositories.devices.resendWebhookDelivery(id, deliveryId),
    // Also on an error: somebody may have resent it already.
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.devices.webhookDeliveries(id),
      }),
    onError: (error) => handleError(error),
  });
}

/** While the session is in one of these, the pairing is still under way. */
const PAIRING_STATUSES = new Set<DeviceStatus>(["CONNECTING", "QR_PENDING"]);

/**
 * Polls the pairing QR (GET /devices/:id/qr) while `enabled` (the connect modal
 * is open). The response carries the live `status`, so the modal reacts to
 * CONNECTED without a separate query. The poll ends with the pairing: once the
 * status is anything but connecting or QR pending (connected, or stopped), or
 * the status cannot be read; a new `attempt` polls again. A new attempt starts
 * with no data: the last status of the one before (an old CONNECTED) is not
 * about this one.
 */
export function useDeviceQr(id: string, enabled: boolean, attempt = 0) {
  return useQuery({
    queryKey: queryKeys.devices.qr(id, attempt),
    queryFn: ({ signal }) => repositories.devices.getQr(id, signal),
    enabled: enabled && Boolean(id),
    refetchInterval: (query) => {
      if (!enabled || query.state.status === "error") return false;
      const status = query.state.data?.status;
      return status === undefined || PAIRING_STATUSES.has(status)
        ? QR_POLL_INTERVAL_MS
        : false;
    },
    refetchIntervalInBackground: false,
    gcTime: 0,
  });
}

/**
 * The WhatsApp groups a connected device participates in (GET /devices/:id/groups).
 * Requires a live socket on the backend, so it's only enabled for a device the
 * caller knows is connected (the Sandbox gates on `enabled`). Not polled — the
 * list is fetched on demand when the group send flow is opened.
 */
export function useDeviceGroups(id: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.devices.groups(id),
    queryFn: ({ signal }) => repositories.devices.listGroups(id, signal),
    enabled: enabled && Boolean(id),
    // Live-socket data (a device can join/leave groups); keep the dedup window
    // short so a reopened picker reflects reality without hammering the socket.
    staleTime: STALE_TIMES.volatile,
    // The endpoint 503s when the socket is down — a retry can't fix that, so
    // fail fast to the error state instead of 3 redundant round-trips.
    retry: false,
  });
}

/**
 * Any type. The answer is the device, so the screen shows the saved name. A
 * poll of the device that was under way is dropped first: its answer was read
 * before the rename and would bring the old name back. A taken name is not
 * toasted: the name field says it.
 */
export function useRenameDevice(id: string) {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (name: string) => repositories.devices.rename(id, name),
    onSuccess: async (device) => {
      await queryClient.cancelQueries({
        queryKey: queryKeys.devices.detail(id),
      });
      queryClient.setQueryData(queryKeys.devices.detail(id), device);
      queryClient.setQueryData<Device[]>(queryKeys.devices.list(), (list) =>
        list?.map((item) => (item.id === device.id ? device : item)),
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() });
    },
    onError: (error) => {
      if (!isDeviceNameTaken(error)) handleError(error);
    },
  });
}

export function useUpdateDeviceWebhooks(id: string) {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (input: UpdateDeviceWebhooksInput) =>
      repositories.devices.updateWebhooks(id, input),
    // The input can carry a secret: do not keep it in the mutation cache.
    gcTime: 0,
    onSuccess: (device) => {
      queryClient.setQueryData(queryKeys.devices.detail(id), device);
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() });
    },
    onError: (error) => handleError(error),
  });
}
