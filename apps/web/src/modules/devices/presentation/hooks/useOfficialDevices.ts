import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { repositories } from "@/core/di/repositories";
import { queryKeys } from "@/core/query/queryKeys";
import { STALE_TIMES } from "@/core/query/staleTimes";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import type {
  OfficialSignupInput,
  RegisterOfficialDeviceInput,
} from "@/modules/devices/domain/entities/Device";
import { isOutcomeUnknown } from "@/modules/devices/presentation/utils/officialDeviceForm";

/** What Meta's console needs from this server, and whether it has a Meta app. */
export function useOfficialSetup(enabled = true) {
  return useQuery({
    queryKey: queryKeys.devices.officialSetup(),
    queryFn: ({ signal }) => repositories.devices.getOfficialSetup(signal),
    enabled,
    staleTime: STALE_TIMES.reference,
  });
}

export function useRegisterOfficialDevice() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (input: RegisterOfficialDeviceInput) =>
      repositories.devices.registerOfficial(input),
    // It carries Meta's token and the webhook secret: do not keep them.
    gcTime: 0,
    // Also after an error: it may have been created with no answer.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() }),
    onError: (error) => {
      // Whoever registers says what to do. The text of some failures, to just
      // try again, would be wrong.
      if (!isOutcomeUnknown(error)) handleError(error);
    },
  });
}

/** The numbers that a login with Facebook reaches. */
export function useListSignupNumbers() {
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (accessToken: string) =>
      repositories.devices.listSignupNumbers(accessToken),
    // It carries the login's token.
    gcTime: 0,
    onError: (error) => handleError(error),
  });
}

/** A number of a login with Facebook (embedded signup). */
export function useSignupOfficialDevice() {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (input: OfficialSignupInput) =>
      repositories.devices.signupOfficial(input),
    // It carries the login and the webhook secret: do not keep them.
    gcTime: 0,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() }),
    onError: (error) => {
      if (!isOutcomeUnknown(error)) handleError(error);
    },
  });
}

export function useUpdateOfficialToken(id: string) {
  const queryClient = useQueryClient();
  const { handleError } = useErrorHandler();
  return useMutation({
    mutationFn: (token: string) =>
      repositories.devices.updateOfficialToken(id, token),
    // It carries Meta's token: do not keep it.
    gcTime: 0,
    onSuccess: (device) => {
      queryClient.setQueryData(queryKeys.devices.detail(id), device);
      queryClient.invalidateQueries({ queryKey: queryKeys.devices.list() });
    },
    onError: (error) => handleError(error),
  });
}
