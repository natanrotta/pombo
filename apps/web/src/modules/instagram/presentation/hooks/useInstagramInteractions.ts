import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { withOneRetry } from "@/modules/official";
import type {
  InstagramInteraction,
  InstagramInteractionKind,
  InstagramInteractionsPage,
  ReplyKind,
} from "@/modules/instagram/domain/entities/Instagram";
import { replaceInteraction } from "@/modules/instagram/presentation/utils/replaceInteraction";

const PAGE_SIZE = 20;
/** Comments arrive through Meta's webhooks: the list looks for them now and
 *  then. Every loaded page is asked again, so it stays cheap and slow. */
const POLL_INTERVAL_MS = 30_000;

/** Empty for every device or every kind. */
export type KindFilter = InstagramInteractionKind | "";

/**
 * The comments and mentions of one device, or of all of them, newest first.
 * `loadMore` adds one page at a time.
 */
export function useInstagramInteractions(
  deviceId: string,
  kind: KindFilter,
  enabled = true,
) {
  return useInfiniteQuery({
    queryKey: queryKeys.instagram.interactions(deviceId, kind),
    queryFn: ({ pageParam, signal }) =>
      repositories.instagram.listInteractions(
        {
          ...(deviceId ? { deviceId } : {}),
          ...(kind ? { kind } : {}),
          ...(pageParam ? { before: pageParam } : {}),
          limit: PAGE_SIZE,
        },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextBefore,
    enabled,
    staleTime: STALE_TIMES.volatile,
    refetchInterval: POLL_INTERVAL_MS,
    // A new filter keeps the list on screen until its own answer arrives.
    placeholderData: keepPreviousData,
  });
}

/** Writes what the API answered into every list that shows it. */
function useWriteInteraction() {
  const queryClient = useQueryClient();
  return (updated: InstagramInteraction) =>
    queryClient.setQueriesData<InfiniteData<InstagramInteractionsPage>>(
      { queryKey: queryKeys.instagram.allInteractions() },
      (data) => replaceInteraction(data, updated),
    );
}

export interface ReplyArgs {
  interaction: Pick<InstagramInteraction, "id" | "deviceId">;
  kind: ReplyKind;
  text: string;
  /** The same one when the person tries the same answer again. */
  idempotencyKey: string;
}

/** An answer in public, or in private to the person. A try with no answer is
 *  repeated once with the same key, so it is never posted twice. */
export function useReplyInteraction() {
  const queryClient = useQueryClient();
  const write = useWriteInteraction();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: ({ interaction, kind, text, idempotencyKey }: ReplyArgs) =>
      withOneRetry(() =>
        repositories.instagram.reply(
          interaction,
          { kind, text },
          idempotencyKey,
        ),
      ),
    onSuccess: write,
    onError: (error) => {
      handleError(error);
      // What can still be done about it changed: ask again.
      if (
        error instanceof AppError &&
        error.code === ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE
      ) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.instagram.allInteractions(),
        });
      }
    },
  });
}

interface HideArgs {
  interaction: Pick<InstagramInteraction, "id" | "deviceId">;
  hidden: boolean;
}

/** Hides a comment from whoever reads the post, or shows it again. */
export function useHideInteraction() {
  const write = useWriteInteraction();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: ({ interaction, hidden }: HideArgs) =>
      repositories.instagram.hide(interaction, hidden),
    onSuccess: write,
    onError: (error) => handleError(error),
  });
}
