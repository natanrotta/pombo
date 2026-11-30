import { Badge, Box, Button, Flex, Skeleton, Spinner, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { DevUserListItemDTO } from "@pingo/shared-types";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { Avatar } from "@/components/ui/avatar";
import { useDevQuickLogin } from "@/modules/development/presentation/hooks/useDevQuickLogin";
import { FiRefreshCw } from "@/shared/components/icons";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";
import { useNotify } from "@/shared/hooks/useNotify";

export function DevQuickLoginPanel() {
  const { t } = useTranslation("auth");
  const { showError } = useNotify();
  const { users, isLoading, isError, refetch, impersonate, impersonatingId } = useDevQuickLogin();

  const handleSelect = async (user: DevUserListItemDTO) => {
    try {
      await impersonate(user.id);
      // A sign-up left half-way would make AuthContext skip `/auth/me`.
      sessionStorage.removeItem(STORAGE_KEYS.emailVerifyToken);
      // Full reload, so AuthContext starts again from the new session cookie.
      window.location.assign(ROUTE_PATHS.devices);
    } catch {
      showError(undefined, t("signIn.devLogin.signInError"));
    }
  };

  return (
    <Stack gap={4}>
      <Text fontSize="sm" color="text.secondary">
        {t("signIn.devLogin.hint")}
      </Text>

      {isLoading && <Skeleton height="64px" borderRadius="lg" />}

      {isError && (
        <Stack gap={3} align="flex-start">
          <Text fontSize="sm" color="text.secondary">
            {t("signIn.devLogin.loadError")}
          </Text>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            <FiRefreshCw />
            {t("signIn.devLogin.retry")}
          </Button>
        </Stack>
      )}

      {!isLoading && !isError && users.length === 0 && (
        <Text fontSize="sm" color="text.secondary">
          {t("signIn.devLogin.empty")}
        </Text>
      )}

      {users.map((user) => (
        <Button
          key={user.id}
          variant="outline"
          // A two-line row: it grows past the recipe's fixed height.
          h="auto"
          p={3}
          w="full"
          justifyContent="flex-start"
          textAlign="left"
          disabled={Boolean(impersonatingId)}
          onClick={() => void handleSelect(user)}
          data-cy={`dev-quick-login-user-${user.email}`}
        >
          <Flex align="center" gap={3} w="full" minW={0}>
            <Avatar size="sm" name={user.name} src={user.avatarUrl ?? undefined} />
            <Box flex="1" minW={0}>
              <Text fontSize="sm" fontWeight="500" color="text.primary" truncate>
                {user.name}
              </Text>
              <Text fontSize="xs" color="text.secondary" truncate>
                {user.email} · {user.accountName}
              </Text>
            </Box>
            {impersonatingId === user.id && <Spinner size="sm" />}
          </Flex>
        </Button>
      ))}
    </Stack>
  );
}

/** Marks anything that exists only in local development. */
export function DevBadge() {
  return (
    <Badge colorPalette="gray" size="sm">
      DEV
    </Badge>
  );
}
