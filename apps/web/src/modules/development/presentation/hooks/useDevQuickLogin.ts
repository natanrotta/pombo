import { useMutation, useQuery } from "@tanstack/react-query";
import { devRepositories } from "@/modules/development/di";

const repo = devRepositories.auth;

// Deliberately outside `queryKeys`, which ships to production.
const DEV_USERS_QUERY_KEY = ["dev", "users"] as const;

export function useDevQuickLogin() {
  const usersQuery = useQuery({
    queryKey: DEV_USERS_QUERY_KEY,
    queryFn: () => repo.listUsers(),
    retry: false,
  });

  const impersonate = useMutation({
    mutationFn: (userId: string) => repo.impersonate(userId),
  });

  return {
    users: usersQuery.data ?? [],
    isLoading: usersQuery.isLoading,
    isError: usersQuery.isError,
    refetch: usersQuery.refetch,
    impersonate: impersonate.mutateAsync,
    impersonatingId: impersonate.isPending ? impersonate.variables : null,
  };
}
