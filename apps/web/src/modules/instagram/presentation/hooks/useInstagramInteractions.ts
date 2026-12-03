import { useEffect, useMemo, useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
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
  ReplyKind,
} from "@/modules/instagram/domain/entities/Instagram";

/** A picture of Meta's CDN changes little; each one is a call to Meta. */
const PREVIEW_STALE_MS = 5 * 60_000;

/**
 * What can still be done about the comments and mentions of the messages on
 * screen, by interaction id. It is not polled: the conversation reads it
 * again when an event changes its messages (`useChatInteractions`).
 */
export function useInstagramInteractions(
  deviceId: string,
  ids: readonly string[],
) {
  const sorted = useMemo(() => [...new Set(ids)].sort(), [ids]);
  const query = useQuery({
    queryKey: queryKeys.instagram.interactions(deviceId, sorted),
    queryFn: ({ signal }) =>
      repositories.instagram.getInteractions(deviceId, sorted, signal),
    enabled: sorted.length > 0,
    staleTime: STALE_TIMES.volatile,
    // New messages change the ids: what was known stays on screen meanwhile.
    placeholderData: keepPreviousData,
  });
  const byId = useMemo(
    () => new Map((query.data ?? []).map((one) => [one.id, one])),
    [query.data],
  );
  return byId;
}

/** Writes what the API answered into every read that has it. */
function useWriteInteraction() {
  const queryClient = useQueryClient();
  return (updated: InstagramInteraction) =>
    queryClient.setQueriesData<InstagramInteraction[]>(
      { queryKey: queryKeys.instagram.allInteractions() },
      (data) =>
        data?.some(({ id }) => id === updated.id)
          ? data.map((one) => (one.id === updated.id ? updated : one))
          : data,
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

export type PreviewSource =
  { kind: "post"; mediaId: string } | { kind: "message"; messageId: string };

/**
 * The picture of a post (by Meta's id) or of what a message shares, as a URL
 * of this page. `isUnavailable` when Meta does not give it (a story that
 * expired, a post it does not show): the bubble says so, with no toast.
 */
export function usePostPreview(deviceId: string, source: PreviewSource | null) {
  const id =
    source === null
      ? ""
      : source.kind === "post"
        ? source.mediaId
        : source.messageId;
  const query = useQuery({
    queryKey: queryKeys.instagram.preview(deviceId, source?.kind ?? "post", id),
    queryFn: () =>
      source?.kind === "message"
        ? repositories.instagram.previewMessage(deviceId, id)
        : repositories.instagram.previewPost(deviceId, id),
    enabled: source !== null,
    staleTime: PREVIEW_STALE_MS,
    retry: false,
  });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!query.data) return;
    // The API sends every file as a download; this page only shows it.
    const next = URL.createObjectURL(
      new Blob([query.data], { type: "image/jpeg" }),
    );
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [query.data]);
  return {
    url,
    isLoading: query.isLoading,
    isUnavailable: query.isError,
  };
}
