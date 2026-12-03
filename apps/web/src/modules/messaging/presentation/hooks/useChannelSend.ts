import { useMutation, useQueries, type Query } from "@tanstack/react-query";
import type { OfficialRecipient } from "@pingo/shared-types";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import {
  isMessageGone,
  withOneRetry,
  type OfficialMessageContent,
} from "@/modules/official";
import {
  FINAL_MESSAGE_STATUSES,
  type MessageStatus,
  type SendDeviceMessageInput,
  type SentMessage,
} from "@/modules/messaging/domain/entities/Message";

export type ChannelSendArgs =
  | {
      deviceId: string;
      input: SendDeviceMessageInput;
      idempotencyKey: string;
      template?: never;
    }
  | {
      /** A template of an official number: it goes through Meta's route,
       *  with the header Meta already has. */
      deviceId: string;
      template: {
        /** A phone (the Sandbox) or a chat (a conversation). */
        to: OfficialRecipient;
        message: OfficialMessageContent;
      };
      idempotencyKey: string;
      input?: never;
    };

/**
 * One send of any channel: the Sandbox's, or a conversation's. A try with no
 * answer is repeated once, with the same key, so it never sends twice. No
 * toast: whoever sends shows why the API refused it, where it was written.
 */
export function useChannelSend() {
  return useMutation({
    mutationFn: async ({
      deviceId,
      input,
      template,
      idempotencyKey,
    }: ChannelSendArgs): Promise<{
      messageId: string;
      status: MessageStatus;
    }> =>
      withOneRetry<{ messageId: string; status: MessageStatus }>(() =>
        template
          ? repositories.official.send(deviceId, template, idempotencyKey)
          : repositories.messaging.send(deviceId, input, idempotencyKey),
      ),
  });
}

/**
 * How often a send is asked again, by its age: the dashboard has 200 requests a
 * minute for each person, and a burst of 10 must not spend them. A fresh send
 * moves fast; an old one rarely does.
 */
const POLL_STEPS: readonly { untilMs: number; everyMs: number }[] = [
  { untilMs: 30_000, everyMs: 2_000 },
  { untilMs: 120_000, everyMs: 5_000 },
];
const SLOW_POLL_MS = 10_000;
/** Only a late receipt settles an UNCERTAIN send, which can take hours. */
const UNCERTAIN_POLL_MS = 20_000;
/** After an error, which is usually gone soon. */
const RETRY_MS = 10_000;
/** A delivered message may never be read: after this, delivered is final. */
const DELIVERED_IS_FINAL_AFTER_MS = 180_000;

/** A send to follow: its id, and when this browser sent it. */
export interface FollowedSend {
  messageId: string;
  sentAt: string;
}

type SentQuery = Query<SentMessage, Error, SentMessage, readonly unknown[]>;

/** When to ask again about a send of `ageMs`; `false` once it cannot change. */
export function pollInterval(
  { state }: Pick<SentQuery, "state">,
  ageMs: number,
): number | false {
  const status = state.data?.status;
  if (
    (status && FINAL_MESSAGE_STATUSES.has(status)) ||
    isMessageGone(state.error)
  ) {
    return false;
  }
  if (status === "DELIVERY_ACK" && ageMs >= DELIVERED_IS_FINAL_AFTER_MS) {
    return false;
  }
  if (state.status === "error") return RETRY_MS;
  if (status === "UNCERTAIN") return UNCERTAIN_POLL_MS;
  return (
    POLL_STEPS.find(({ untilMs }) => ageMs < untilMs)?.everyMs ?? SLOW_POLL_MS
  );
}

/** By the id the send answered with. Stable, so that the result is only new
 *  when a status is. */
const byMessageId = (
  results: { data?: SentMessage }[],
): Map<string, SentMessage> =>
  new Map(
    results.flatMap(({ data }) =>
      data ? [[data.messageId, data] as const] : [],
    ),
  );

/**
 * Follows sends until each one cannot change any more:
 * queued → sent → delivered → read, or failed. A send that leaves the list is
 * no longer asked about (`gcTime: 0`), and nothing is asked while `isPaused`
 * (a rate limit is counting down).
 */
export function useSentMessages(
  deviceId: string,
  sends: readonly FollowedSend[],
  isPaused = false,
): Map<string, SentMessage> {
  return useQueries({
    queries: sends.map(({ messageId, sentAt }) => {
      const sentAtMs = Date.parse(sentAt);
      return {
        queryKey: queryKeys.messaging.sentMessage(deviceId, messageId),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          repositories.messaging.getSent(deviceId, messageId, signal),
        enabled: !isPaused,
        refetchInterval: (query: SentQuery) =>
          pollInterval(query, Date.now() - sentAtMs),
        staleTime: 0,
        gcTime: 0,
      };
    }),
    combine: byMessageId,
  });
}
