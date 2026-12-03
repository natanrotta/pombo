import { useCallback, useMemo, useState } from "react";
import { Button, Flex, Icon, useDisclosure } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiCode, FiDownload, FiPlus } from "@/shared/components/icons";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { useNotify } from "@/shared/hooks/useNotify";
import { downloadJson } from "@/shared/utils/download";
import { useDevicesList } from "@/modules/devices";
import { ApiStatusCard } from "@/modules/account/presentation/components/ApiStatusCard";
import { ApiTokensPanel } from "@/modules/account/presentation/components/ApiTokensPanel";
import { ConnectPanel } from "@/modules/account/presentation/components/ConnectPanel";
import {
  CreateApiTokenModal,
  type CreatedToken,
} from "@/modules/account/presentation/components/CreateApiTokenModal";
import { useApiStatus } from "@/modules/account/presentation/hooks/useApiStatus";
import { resolveApiEndpoints } from "@/modules/account/presentation/utils/apiUrl";
import { buildPostmanCollection } from "@/modules/account/presentation/utils/postmanCollection";

/**
 * API e MCP: whether the API answers and how much it is used, the account's
 * tokens, and how a system connects with one, by MCP or by REST.
 */
export function ApiPage() {
  const { t } = useTranslation("settings");
  const { showSuccess } = useNotify();
  const endpoints = useMemo(() => resolveApiEndpoints(), []);
  const statusQuery = useApiStatus();
  const devicesQuery = useDevicesList();
  const devices = useMemo(
    () =>
      (devicesQuery.data ?? []).map(({ id, name, type }) => ({
        id,
        name,
        type,
      })),
    [devicesQuery.data],
  );
  // A token needs a device: no token is made before the list is known.
  const canCreate = devicesQuery.isSuccess;
  const createModal = useDisclosure();
  // The token made on this screen fills the Conectar values until the screen
  // closes or the token is revoked; it is never stored anywhere.
  const [created, setCreated] = useState<CreatedToken | null>(null);

  const handleRevoked = useCallback(
    (id: string) =>
      setCreated((current) => (current?.id === id ? null : current)),
    [],
  );

  const handleDownloadCollection = useCallback(() => {
    downloadJson(
      "pingo-api.postman_collection.json",
      buildPostmanCollection(endpoints.rest),
    );
    showSuccess(t("apiPage.collection.success"));
  }, [endpoints.rest, showSuccess, t]);

  return (
    <>
      <PageHeader
        icon={FiCode}
        title={t("apiPage.title")}
        description={t("apiPage.description")}
        actions={
          <>
            <Button variant="outline" onClick={handleDownloadCollection}>
              <Icon boxSize={3.5}>
                <FiDownload />
              </Icon>
              {t("apiPage.collection.button")}
            </Button>
            <Button disabled={!canCreate} onClick={createModal.onOpen}>
              <Icon boxSize={3.5}>
                <FiPlus />
              </Icon>
              {t("apiPage.newToken")}
            </Button>
          </>
        }
      />
      <Flex
        direction={{ base: "column", xl: "row" }}
        align={{ base: "stretch", xl: "flex-start" }}
        gap="4"
      >
        <Flex direction="column" gap="4" flex="1" minW={0}>
          <ApiStatusCard
            mcpUrl={endpoints.mcp}
            status={statusQuery.data}
            isDown={statusQuery.isError}
          />
          <ApiTokensPanel
            devices={devices}
            onCreate={createModal.onOpen}
            canCreate={canCreate}
            onRevoked={handleRevoked}
          />
        </Flex>
        <ConnectPanel
          restUrl={endpoints.rest}
          mcpUrl={endpoints.mcp}
          token={created?.token ?? null}
          onDownloadCollection={handleDownloadCollection}
        />
      </Flex>
      <CreateApiTokenModal
        isOpen={createModal.open}
        onClose={createModal.onClose}
        devices={devices}
        onCreated={setCreated}
      />
    </>
  );
}
