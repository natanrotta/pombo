import { useQuery } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";

/** A minute: a new conversation is rare while the Sandbox is open. */
const STALE_MS = 60_000;

/**
 * The conversations an Instagram account can write to: it has no phone, and
 * only answers whoever wrote. The most recent ones, as the inbox lists them.
 */
export function useSandboxRecipients(deviceId: string) {
  return useQuery({
    queryKey: queryKeys.messaging.recipients(deviceId),
    queryFn: ({ signal }) =>
      repositories.conversations.listChats(deviceId, "", signal),
    staleTime: STALE_MS,
    select: (chats) =>
      chats.map((chat) => ({
        id: chat.id,
        name: chat.name,
        username: chat.username,
      })),
  });
}
