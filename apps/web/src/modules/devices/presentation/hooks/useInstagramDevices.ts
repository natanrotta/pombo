import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type { InstagramSignupInput } from "@/modules/devices/domain/entities/Device";

/** What Meta's console needs for Instagram, and whether this server has it. */
export function useInstagramSetup(enabled = true) {
  return useQuery({
    queryKey: queryKeys.devices.instagramSetup(),
    queryFn: ({ signal }) => repositories.devices.getInstagramSetup(signal),
    enabled,
    staleTime: STALE_TIMES.reference,
  });
}

/**
 * The accounts that a login with Facebook reaches.
 *
 * No hook-level `onError` on purpose, here and in `useSignupInstagramDevice`:
 * the caller owns the failure, because the connect modal says it in its own
 * step instead of a toast (`useMetaSignup` catches what `mutateAsync` throws).
 */
export function useListSignupInstagramAccounts() {
  return useMutation({
    mutationFn: (accessToken: string) =>
      repositories.devices.listSignupInstagramAccounts(accessToken),
    // It carries the login's token.
    gcTime: 0,
  });
}

/** An account of a login with Facebook. */
export function useSignupInstagramDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: InstagramSignupInput) =>
      repositories.devices.signupInstagram(input),
    // It carries the login and the webhook secret: do not keep them.
    gcTime: 0,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() }),
  });
}

/** A new login with Facebook becomes the token of the account. */
export function useUpdateInstagramToken(id: string) {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (accessToken: string) =>
      repositories.devices.updateInstagramToken(id, accessToken),
    // It carries the login: do not keep it.
    gcTime: 0,
    onSuccess: (device) => {
      queryClient.setQueryData(queryKeys.devices.detail(id), device);
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() });
    },
    onError: (error) => handleError(error),
  });
}

/** Asks Meta now how the device is. Nothing checks it by the clock. */
export function useCheckInstagramHealth(id: string) {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: () => repositories.devices.checkInstagramHealth(id),
    onSuccess: (device) => {
      queryClient.setQueryData(queryKeys.devices.detail(id), device);
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() });
    },
    onError: (error) => handleError(error),
  });
}
