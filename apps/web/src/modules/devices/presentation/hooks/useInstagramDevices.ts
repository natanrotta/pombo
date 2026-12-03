import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type {
  InstagramLoginSignupInput,
  InstagramSignupInput,
  RegisterInstagramDeviceInput,
} from "@/modules/devices/domain/entities/Device";
import { isInstagramOutcomeUnknown } from "@/modules/devices/presentation/utils/instagramDeviceForm";

/** What Meta's console needs for Instagram, and whether this server has it. */
export function useInstagramSetup(enabled = true) {
  return useQuery({
    queryKey: queryKeys.devices.instagramSetup(),
    queryFn: ({ signal }) => repositories.devices.getInstagramSetup(signal),
    enabled,
    staleTime: STALE_TIMES.reference,
  });
}

export function useRegisterInstagramDevice() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (input: RegisterInstagramDeviceInput) =>
      repositories.devices.registerInstagram(input),
    // It carries Meta's token and the webhook secret: do not keep them.
    gcTime: 0,
    // Also after an error: it may have been created with no answer.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() }),
    onError: (error) => {
      // Whoever registers says what to do when nobody knows the outcome.
      if (!isInstagramOutcomeUnknown(error)) handleError(error);
    },
  });
}

/** The accounts that a login with Facebook reaches. */
export function useListSignupInstagramAccounts() {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (accessToken: string) =>
      repositories.devices.listSignupInstagramAccounts(accessToken),
    // It carries the login's token.
    gcTime: 0,
    onError: (error) => handleError(error),
  });
}

/** An account of a login with Facebook. */
export function useSignupInstagramDevice() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (input: InstagramSignupInput) =>
      repositories.devices.signupInstagram(input),
    // It carries the login and the webhook secret: do not keep them.
    gcTime: 0,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() }),
    onError: (error) => {
      if (!isInstagramOutcomeUnknown(error)) handleError(error);
    },
  });
}

/** An account of Instagram's own login (no Facebook Page). */
export function useSignupInstagramLoginDevice() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (input: InstagramLoginSignupInput) =>
      repositories.devices.signupInstagramLogin(input),
    // It carries the login's code and the webhook secret.
    gcTime: 0,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() }),
    onError: (error) => {
      if (!isInstagramOutcomeUnknown(error)) handleError(error);
    },
  });
}

export function useUpdateInstagramToken(id: string) {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (token: string) =>
      repositories.devices.updateInstagramToken(id, token),
    // It carries Meta's token: do not keep it.
    gcTime: 0,
    onSuccess: (device) => {
      queryClient.setQueryData(queryKeys.devices.detail(id), device);
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() });
    },
    onError: (error) => handleError(error),
  });
}
