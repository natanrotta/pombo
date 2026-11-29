import { useCallback, useState } from "react";
import {
  Button,
  Flex,
  Icon,
  Stack,
  Text,
  useDisclosure,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiPlus, FiShield } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useNotify } from "@/shared/hooks/useNotify";
import { useDevicesList } from "@/modules/devices";
import { ApiTokenCard } from "@/modules/account/presentation/components/ApiTokenCard";
import { ApiTokenRevealModal } from "@/modules/account/presentation/components/ApiTokenRevealModal";
import { CreateApiTokenModal } from "@/modules/account/presentation/components/CreateApiTokenModal";
import {
  useApiTokens,
  useRevokeApiToken,
} from "@/modules/account/presentation/hooks/useApiTokens";

/** The account's tokens: create, see what each one may do, revoke. */
export function ApiTokensSection() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const { showSuccess } = useNotify();
  const { data: tokens = [], isLoading, isError, refetch } = useApiTokens();
  const { data: devices = [] } = useDevicesList();
  const { mutate: revoke } = useRevokeApiToken();
  const createModal = useDisclosure();
  const revokeConfirm = useConfirm();

  // The clear token is shown exactly once, right after it is created.
  const [clearToken, setClearToken] = useState<string | null>(null);
  const handleCloseReveal = useCallback(() => setClearToken(null), []);

  const handleConfirmRevoke = () =>
    revokeConfirm.confirm((id) =>
      revoke(id, { onSuccess: () => showSuccess(t("apiToken.revoked")) }),
    );

  return (
    <Stack gap={3}>
      <Flex align="center" justify="space-between" gap={3}>
        <Text as="h2" textStyle="title" color="text.primary">
          {t("apiToken.title")}
        </Text>
        {tokens.length > 0 && (
          <Button onClick={createModal.onOpen}>
            <Icon>
              <FiPlus />
            </Icon>
            {t("apiToken.create.action")}
          </Button>
        )}
      </Flex>

      {isLoading ? (
        <SectionCardSkeleton lines={2} />
      ) : isError && tokens.length === 0 ? (
        // Not "you have no tokens": they exist, only the list failed.
        <EmptyState
          icon={FiShield}
          title={t("apiToken.error.title")}
          description={t("apiToken.error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void refetch()}
        />
      ) : tokens.length === 0 ? (
        <EmptyState
          icon={FiShield}
          title={t("apiToken.empty.title")}
          description={t("apiToken.empty.description")}
          actionLabel={t("apiToken.create.action")}
          onAction={createModal.onOpen}
        />
      ) : (
        tokens.map((token) => (
          <ApiTokenCard
            key={token.id}
            token={token}
            // A deleted device keeps the token limited, so it is still listed.
            deviceNames={token.deviceIds.map(
              (id) =>
                devices.find((device) => device.id === id)?.name ??
                t("apiToken.unknownDevice"),
            )}
            onRevoke={revokeConfirm.requestConfirm}
          />
        ))
      )}

      <CreateApiTokenModal
        isOpen={createModal.open}
        onClose={createModal.onClose}
        onCreated={setClearToken}
      />
      <ApiTokenRevealModal token={clearToken} onClose={handleCloseReveal} />
      <ConfirmDialog
        isOpen={revokeConfirm.isOpen}
        onClose={revokeConfirm.cancel}
        onConfirm={handleConfirmRevoke}
        title={t("apiToken.revokeConfirm.title")}
        description={t("apiToken.revokeConfirm.description")}
        confirmLabel={t("apiToken.revoke")}
      />
    </Stack>
  );
}
