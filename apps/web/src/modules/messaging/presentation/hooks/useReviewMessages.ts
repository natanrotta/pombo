import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type { ReviewAction } from "@/modules/messaging/domain/entities/Message";

const REVIEW_POLL_INTERVAL_MS = 10_000;

/** The sends that need a person. Agents add to it at any time, so it polls. */
export function useReviewMessages() {
  return useQuery({
    queryKey: queryKeys.messaging.review(),
    queryFn: ({ signal }) => repositories.messaging.listForReview(signal),
    staleTime: STALE_TIMES.volatile,
    refetchInterval: REVIEW_POLL_INTERVAL_MS,
  });
}

export function useReviewMessage() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: ReviewAction }) =>
      repositories.messaging.review(id, action),
    onError: (error) => handleError(error),
    // Also on an error: usually the message had already changed. Returned, so
    // the buttons stay busy until the list is up to date.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.messaging.review(),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.messaging.queueSummary(),
        }),
      ]),
  });
}
