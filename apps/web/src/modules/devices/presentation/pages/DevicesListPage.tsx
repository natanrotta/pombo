import { useCallback, useMemo, useState } from "react";
import { Box, Button, Flex, Icon, useDisclosure } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { FiPlus, FiSmartphone } from "@/shared/components/icons";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { StatTiles } from "@/shared/components/ui/StatTiles";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import { InlineSelect } from "@/shared/components/ui/InlineSelect";
import { ViewToggle } from "@/shared/components/ui/ViewToggle";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { ListPageSkeleton } from "@/shared/components/skeletons/ListPageSkeleton";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useDebounce } from "@/shared/hooks/useDebounce";
import { useNotify } from "@/shared/hooks/useNotify";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { DevicesCollection } from "@/modules/devices/presentation/components/DevicesCollection";
import { CreateDeviceModal } from "@/modules/devices/presentation/components/CreateDeviceModal";
import {
  useDevicesList,
  useDeleteDevice,
  useDisconnectDevice,
  usePrefetchDevice,
} from "@/modules/devices/presentation/hooks/useDevices";
import { useDevicesView } from "@/modules/devices/presentation/hooks/useDevicesView";
import { useQueuedMessages } from "@/modules/devices/presentation/hooks/useQueuedMessages";
import type { Device } from "@/modules/devices/domain/entities/Device";
import {
  countDevices,
  filterDevices,
  type DeviceFilter,
} from "@/modules/devices/presentation/utils/filterDevices";

export function DevicesListPage() {
  const { t } = useTranslation("devices");
  const navigate = useNavigate();
  const { showSuccess } = useNotify();

  const { data: devices = [], isLoading } = useDevicesList();
  const { data: queue } = useQueuedMessages();
  const deleteDevice = useDeleteDevice();
  const disconnectDevice = useDisconnectDevice();
  const prefetchDevice = usePrefetchDevice();
  const createModal = useDisclosure();
  const deleteConfirm = useConfirm();
  const disconnectConfirm = useConfirm();

  // Not cleared on close: its type picks the text of the dialog, which is still
  // on screen while it goes away.
  const [deviceToDelete, setDeviceToDelete] = useState<Device | null>(null);

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const [statusFilter, setStatusFilter] = useState<DeviceFilter>("all");
  const [view, setView] = useDevicesView();

  const stats = useMemo(() => countDevices(devices), [devices]);
  const filtered = useMemo(
    () => filterDevices(devices, debouncedSearch, statusFilter),
    [devices, debouncedSearch, statusFilter],
  );

  const handleOpen = useCallback(
    (id: string) => navigate(ROUTE_PATHS.deviceDetail.replace(":id", id)),
    [navigate],
  );
  const { requestConfirm: requestDelete } = deleteConfirm;
  const handleDelete = useCallback(
    (id: string) => {
      setDeviceToDelete(devices.find((device) => device.id === id) ?? null);
      requestDelete(id);
    },
    [devices, requestDelete],
  );
  const handleConfirmDelete = useCallback(() => {
    deleteConfirm.confirm(async () => {
      if (!deviceToDelete) return;
      try {
        await deleteDevice.mutateAsync(deviceToDelete);
        showSuccess(t("list.deleted"));
      } catch {
        // Error surfaced by the mutation's onError toast.
      }
    });
  }, [deleteConfirm, deleteDevice, deviceToDelete, showSuccess, t]);
  const handleConfirmDisconnect = useCallback(() => {
    disconnectConfirm.confirm(async (id) => {
      try {
        await disconnectDevice.mutateAsync(id);
        showSuccess(t("list.disconnected"));
      } catch {
        // Error surfaced by the mutation's onError toast.
      }
    });
  }, [disconnectConfirm, disconnectDevice, showSuccess, t]);

  const hasDevices = devices.length > 0;

  return (
    <>
      <PageHeader
        icon={FiSmartphone}
        title={t("list.title")}
        description={t("list.description")}
        actions={
          <Button onClick={createModal.onOpen} data-cy="devices-add">
            <Icon boxSize={3.5}>
              <FiPlus />
            </Icon>
            {t("list.add")}
          </Button>
        }
      />

      {isLoading ? (
        <ListPageSkeleton />
      ) : (
        <Flex direction="column" gap={6}>
          <StatTiles
            items={[
              { label: t("list.stats.total"), value: padCount(stats.total) },
              {
                label: t("list.stats.connected"),
                value: padCount(stats.online),
                tone: "success",
              },
              {
                label: t("list.stats.disconnected"),
                value: padCount(stats.notOnline),
                tone: "error",
              },
              {
                label: t("list.stats.queued"),
                value: padCount(queue?.pending ?? 0),
                tone: "info",
              },
            ]}
          />

          {hasDevices && (
            <Flex gap={2.5} align="center" wrap="wrap">
              <Box flex={{ base: "1 1 100%", md: "1 1 240px" }} minW={0}>
                <FilterBar
                  searchValue={search}
                  onSearchChange={setSearch}
                  searchPlaceholder={t("list.searchPlaceholder")}
                  trailing={
                    <InlineSelect<DeviceFilter>
                      value={statusFilter}
                      onChange={setStatusFilter}
                      ariaLabel={t("list.filter.label")}
                      dataCy="devices-status-filter"
                      options={[
                        { value: "all", label: t("list.filter.all") },
                        {
                          value: "online",
                          label: t("list.filter.connected"),
                        },
                        {
                          value: "offline",
                          label: t("list.filter.disconnected"),
                        },
                        { value: "pending", label: t("list.filter.pairing") },
                      ]}
                    />
                  }
                />
              </Box>
              <ViewToggle
                value={view}
                onChange={setView}
                gridLabel={t("list.view.grid")}
                listLabel={t("list.view.list")}
              />
            </Flex>
          )}

          {!hasDevices ? (
            <EmptyState
              icon={FiSmartphone}
              title={t("list.empty.title")}
              description={t("list.empty.description")}
              actionLabel={t("list.add")}
              onAction={createModal.onOpen}
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={FiSmartphone}
              title={t("list.noResults.title")}
              description={t("list.noResults.description")}
              size="sm"
            />
          ) : (
            <DevicesCollection
              devices={filtered}
              view={view}
              onOpen={handleOpen}
              onHover={prefetchDevice}
              onDelete={handleDelete}
              onDisconnect={disconnectConfirm.requestConfirm}
              onAdd={createModal.onOpen}
            />
          )}
        </Flex>
      )}

      <CreateDeviceModal
        isOpen={createModal.open}
        onClose={createModal.onClose}
      />
      <ConfirmDialog
        isOpen={deleteConfirm.isOpen}
        onClose={deleteConfirm.cancel}
        onConfirm={handleConfirmDelete}
        title={t("list.deleteConfirm.title")}
        description={t(
          `list.deleteConfirm.description.${deviceToDelete?.type ?? "WHATSAPP"}`,
        )}
        confirmLabel={t("list.delete")}
        isDanger
        isLoading={deleteDevice.isPending}
      />
      <ConfirmDialog
        isOpen={disconnectConfirm.isOpen}
        onClose={disconnectConfirm.cancel}
        onConfirm={handleConfirmDisconnect}
        title={t("list.disconnectConfirm.title")}
        description={t("list.disconnectConfirm.description")}
        confirmLabel={t("list.disconnect")}
        isDanger={false}
        isLoading={disconnectDevice.isPending}
      />
    </>
  );
}

/** The counters read as fixed-width pairs (`03`), like the design. */
function padCount(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}
