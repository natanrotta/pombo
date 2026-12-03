import { useMutation, useQuery } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import {
  FINAL_MESSAGE_STATUSES,
  type SendChatInput,
} from "@/modules/messaging/domain/entities/Message";

export interface SendMessageArgs {
  deviceId: string;
  input: SendChatInput;
  /** The same one when the person tries again after an error. */
  idempotencyKey: string;
}

/**
 * A reply of the inbox, to a chat of an unofficial device. There is nothing to
 * invalidate — the caller follows the result with `useMessageStatus`. Errors
 * surface via the shared error toast.
 */
export function useSendMessage() {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: ({ deviceId, input, idempotencyKey }: SendMessageArgs) =>
      repositories.messaging.sendToChat(deviceId, input, idempotencyKey),
    onError: (error) => handleError(error),
  });
}

const MESSAGE_STATUS_POLL_MS = 2_000;
/** Only a late receipt settles an UNCERTAIN send, which can take hours. */
const UNCERTAIN_STATUS_POLL_MS = 20_000;

/**
 * Polls `GET /messages/:id` so the screen reflects the live delivery status
 * (PENDING → SERVER_ACK → DELIVERY_ACK → READ / FAILED). Polling stops once a
 * final status (READ, PLAYED or FAILED) is reached. `gcTime: 0` drops the snapshot
 * as soon as the result panel unmounts, so a new send starts clean.
 */
export function useMessageStatus(messageId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.messaging.messageStatus(messageId ?? ""),
    queryFn: ({ signal }) =>
      repositories.messaging.getStatus(messageId as string, signal),
    enabled: enabled && Boolean(messageId),
    refetchInterval: (query) => {
      // Stop on a hard error (retries already exhausted) — otherwise a
      // permanent 4xx/5xx would re-fire the failing request every 2s forever
      // (data stays undefined, so the terminal-status check never trips).
      if (query.state.status === "error") return false;
      const status = query.state.data?.status;
      if (status && FINAL_MESSAGE_STATUSES.has(status)) return false;
      return status === "UNCERTAIN"
        ? UNCERTAIN_STATUS_POLL_MS
        : MESSAGE_STATUS_POLL_MS;
    },
    // Canonical polling pairing: always stale + evict on unmount, so the
    // refetchInterval is the sole source of truth (no stale snapshot on remount).
    staleTime: 0,
    gcTime: 0,
  });
}
