import { useMutation, useQuery } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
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
/** After an error, which is usually gone soon. */
const STATUS_RETRY_MS = 10_000;
const TERMINAL: ReadonlySet<OfficialMessageStatus["status"]> = new Set([
  "READ",
  "PLAYED",
  "FAILED",
] as const);

/** The API says that the message does not exist. Not any 404: one from a proxy,
 *  during a deploy, says nothing about it. */
export const isMessageGone = (error: unknown): boolean =>
  error instanceof AppError &&
  error.statusCode === 404 &&
  error.code === ErrorCodes.MESSAGE_NOT_FOUND;

/** Follows a message that is not in an open chat, until it cannot change any
 *  more or does not exist. */
export function useOfficialMessageStatus(messageId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.official.messageStatus(messageId),
    queryFn: ({ signal }) => repositories.official.getStatus(messageId, signal),
    enabled,
    refetchInterval: ({ state }) => {
      if (
        isMessageGone(state.error) ||
        (state.data && TERMINAL.has(state.data.status))
      ) {
        return false;
      }
      return state.status === "error" ? STATUS_RETRY_MS : STATUS_POLL_MS;
    },
    staleTime: 0,
    gcTime: 0,
  });
}
