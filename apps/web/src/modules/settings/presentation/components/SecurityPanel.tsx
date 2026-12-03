import { Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiKey } from "@/shared/components/icons";
import { Panel } from "@/shared/components/ui/Panel";
import { ToneTile } from "@/shared/components/ui/ToneTile";
import type { AuthUser } from "@/modules/auth";
import { usePasswordLink } from "@/modules/settings/presentation/hooks/usePasswordLink";

interface SecurityPanelProps {
  user: AuthUser;
}

/**
 * Segurança: the password is changed through a link sent to the user's
 * e-mail. An account that signs in only with Google has no password here.
 */
export function SecurityPanel({ user }: SecurityPanelProps) {
  const { t } = useTranslation("settings");
  const link = usePasswordLink();

  return (
    <Panel>
      <Flex
        align={{ base: "flex-start", md: "center" }}
        direction={{ base: "column", md: "row" }}
        gap="3.5"
        px="5"
        py="4"
      >
        <Flex align="center" gap="3.5" flex="1" minW="0">
          <ToneTile icon={FiKey} tone="neutral" />
          <Flex direction="column" minW="0">
            <Text as="h2" textStyle="sectionTitle" color="text.primary">
              {t("security.password")}
            </Text>
            <Text fontSize="xs" color="text.muted">
              {user.hasPassword
                ? t("security.passwordDescription")
                : t("security.googleOnly")}
            </Text>
          </Flex>
        </Flex>
        {user.hasPassword ? (
          <Button
            variant="outline"
            size="sm"
            loading={link.isPending}
            onClick={() => link.mutate(user.email)}
            data-cy="settings-change-password"
          >
            {t("security.changePassword")}
          </Button>
        ) : null}
      </Flex>
    </Panel>
  );
}
