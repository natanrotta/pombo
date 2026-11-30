import { useMemo } from "react";
import { Box, Button, Flex, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { FiFileText, FiRefreshCw } from "@/shared/components/icons";
import { SelectField } from "@/shared/components/forms/SelectField";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ListPageSkeleton } from "@/shared/components/skeletons/ListPageSkeleton";
import { DEVICE_CAPABILITIES, useDevicesList } from "@/modules/devices";
import { TemplateList } from "@/modules/templates/presentation/components/TemplateList";
import { TemplateSyncStatus } from "@/modules/templates/presentation/components/TemplateSyncStatus";
import {
  useSyncTemplates,
  useTemplates,
} from "@/modules/templates/presentation/hooks/useTemplates";

const DEVICE_PARAM = "device";

/** The message templates of an official device, imported from Meta. The device
 *  is in the URL, because other screens link to it. */
export function TemplatesPage() {
  const { t } = useTranslation("templates");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const devicesQuery = useDevicesList();
  const devices = useMemo(
    () =>
      (devicesQuery.data ?? []).filter(
        ({ type }) => DEVICE_CAPABILITIES[type].hasTemplates,
      ),
    [devicesQuery.data],
  );
  const device =
    devices.find(({ id }) => id === params.get(DEVICE_PARAM)) ?? devices[0];
  const deviceId = device?.id ?? "";

  const { data: catalog, isLoading, isError, refetch } = useTemplates(deviceId);
  const syncTemplates = useSyncTemplates();
  const isSyncing =
    (syncTemplates.isPending && syncTemplates.variables === deviceId) ||
    catalog?.sync?.status === "RUNNING";
  const startSync = () => syncTemplates.mutate(deviceId);

  const renderTemplates = () => {
    if (isLoading) return <ListPageSkeleton />;
    if (!catalog) {
      return (
        <EmptyState
          icon={FiFileText}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={isError ? tc("actions.retry") : undefined}
          onAction={() => void refetch()}
        />
      );
    }
    return (
      <>
        <TemplateSyncStatus sync={catalog.sync} />
        {catalog.templates.length > 0 ? (
          <TemplateList key={deviceId} templates={catalog.templates} />
        ) : (
          <EmptyState
            icon={FiFileText}
            title={t("empty.title")}
            description={t(isSyncing ? "empty.syncing" : "empty.description")}
            actionLabel={isSyncing ? undefined : t("sync.action")}
            onAction={startSync}
          />
        )}
      </>
    );
  };

  return (
    <>
      <PageHeader
        icon={FiFileText}
        title={t("title")}
        description={t("description")}
        actions={
          device && (
            <Button onClick={startSync} loading={isSyncing}>
              <Icon boxSize={3.5}>
                <FiRefreshCw />
              </Icon>
              {t("sync.action")}
            </Button>
          )
        }
      />

      {devicesQuery.isLoading ? (
        <ListPageSkeleton />
      ) : device ? (
        <Flex direction="column" gap={4}>
          <Flex align="center" gap={3} wrap="wrap">
            <Box w={{ base: "full", sm: "320px" }}>
              <SelectField
                aria-label={t("device")}
                value={deviceId}
                onChange={(id) =>
                  setParams({ [DEVICE_PARAM]: id }, { replace: true })
                }
                options={devices.map(({ id, name }) => ({
                  value: id,
                  label: name,
                }))}
              />
            </Box>
            <DeviceTypeIcon type={device.type} showLabel />
          </Flex>
          {renderTemplates()}
        </Flex>
      ) : devicesQuery.isError ? (
        // Not "you have no official device": only the list failed.
        <EmptyState
          icon={FiFileText}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void devicesQuery.refetch()}
        />
      ) : (
        <EmptyState
          icon={FiFileText}
          title={t("noDevice.title")}
          description={t("noDevice.description")}
          actionLabel={t("noDevice.action")}
          onAction={() => navigate(ROUTE_PATHS.devices)}
        />
      )}
    </>
  );
}
