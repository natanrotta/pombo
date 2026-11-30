import { useMutation, useQuery } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { withOneRetry } from "@/modules/official/presentation/utils/sendOutcome";
import type {
  OfficialMessageStatus,
  SendOfficialInput,
} from "@/modules/official/domain/entities/OfficialMessage";

export interface SendOfficialArgs {
  deviceId: string;
  input: SendOfficialInput;
  /** The same one when the person tries the same content again. */
  idempotencyKey: string;
}

/** Sends through Meta's API. Used by the inbox and the sandbox. A try with no
 *  answer is repeated once, with the same key. */
export function useSendOfficialMessage() {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: ({ deviceId, input, idempotencyKey }: SendOfficialArgs) =>
      withOneRetry(() =>
        repositories.official.send(deviceId, input, idempotencyKey),
      ),
    onError: (error) => handleError(error),
  });
}

const STATUS_POLL_MS = 2_000;
const TERMINAL: ReadonlySet<OfficialMessageStatus["status"]> = new Set([
  "READ",
  "PLAYED",
  "FAILED",
] as const);

/** Follows a message that is not in an open chat, until it cannot change any
 *  more or the request fails. */
export function useOfficialMessageStatus(messageId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.official.messageStatus(messageId),
    queryFn: ({ signal }) => repositories.official.getStatus(messageId, signal),
    enabled,
    refetchInterval: ({ state }) =>
      state.status === "error" ||
      (state.data && TERMINAL.has(state.data.status))
        ? false
        : STATUS_POLL_MS,
    staleTime: 0,
    gcTime: 0,
  });
}
