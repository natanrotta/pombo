import { useCallback, useMemo, useRef, useState } from "react";
import { Box, Button, Icon, useDisclosure } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { DEVICE_TYPES } from "@pingo/shared-types";
import {
  FiList,
  FiPlus,
  FiSmartphone,
  FiGrid,
} from "@/shared/components/icons";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { Panel } from "@/shared/components/ui/Panel";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import { FilterMenu } from "@/shared/components/ui/FilterMenu";
import { SegmentedControl } from "@/shared/components/ui/SegmentedControl";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { TableSkeleton } from "@/shared/components/skeletons/TableSkeleton";
import { useDebounce } from "@/shared/hooks/useDebounce";
import { useNotify } from "@/shared/hooks/useNotify";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import type { Device } from "@/modules/devices/domain/entities/Device";
import { DevicesTable } from "@/modules/devices/presentation/components/DevicesTable";
import { CreateDeviceModal } from "@/modules/devices/presentation/components/CreateDeviceModal";
import { QrConnectModal } from "@/modules/devices/presentation/components/QrConnectModal";
import {
  useDeleteDevice,
  useDevicesList,
  useDisconnectDevice,
  usePrefetchDevice,
} from "@/modules/devices/presentation/hooks/useDevices";
import { useDevicesLayout } from "@/modules/devices/presentation/hooks/useDevicesLayout";
import {
  filterDevices,
  type DeviceChannelFilter,
  type DeviceStatusFilter,
} from "@/modules/devices/presentation/utils/filterDevices";
import { isPaired } from "@/modules/devices/presentation/utils/deviceDisplay";

const deviceDetailPath = (id: string) =>
  ROUTE_PATHS.deviceDetail.replace(":id", id);
/** The sandbox with this device chosen (`?device=`). */
const sandboxPath = (id: string) =>
  `${ROUTE_PATHS.sandbox}?${new URLSearchParams({ device: id })}`;

/**
 * Dispositivos: every channel of the account in one table, searchable and
 * filtered by channel and status, in one list or split by type. A row opens
 * the device; its menu edits, connects (the pairing QR) or disconnects, tests a
 * send and deletes (after a confirmation). The list polls (`useDevicesList`):
 * every 3 s for the first two minutes of a WhatsApp session connecting, every
 * 15 s otherwise.
 */
export function DevicesListPage() {
  const { t } = useTranslation("devices");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const { showSuccess } = useNotify();

  const { data: devices = [], isLoading, isError, refetch } = useDevicesList();
  const deleteDevice = useDeleteDevice();
  const disconnectDevice = useDisconnectDevice();
  const { mutate: disconnect } = disconnectDevice;
  const prefetchDevice = usePrefetchDevice();
  const createModal = useDisclosure();

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const [channel, setChannel] = useState<DeviceChannelFilter>("all");
  const [status, setStatus] = useState<DeviceStatusFilter>("all");
  const [layout, setLayout] = useDevicesLayout();

  // Kept after the dialog closes: its name is still on screen while it leaves.
  const [deviceToDelete, setDeviceToDelete] = useState<Device | null>(null);
  const deleteDialog = useDisclosure();
  /** One confirm per dialog: a second click while it closes deletes nothing. */
  const deleteConfirmedRef = useRef(false);

  // Kept after the modal closes, like the device to delete.
  const [deviceToConnect, setDeviceToConnect] = useState<Device | null>(null);
  const connectModal = useDisclosure();

  // The number being disconnected: its menu item waits for the answer.
  const busyIds = useMemo(
    () =>
      new Set(
        disconnectDevice.isPending && disconnectDevice.variables
          ? [disconnectDevice.variables]
          : [],
      ),
    [disconnectDevice.isPending, disconnectDevice.variables],
  );

  const filtered = useMemo(
    () => filterDevices(devices, { search: debouncedSearch, channel, status }),
    [devices, debouncedSearch, channel, status],
  );

  const clearFilters = useCallback(() => {
    setSearch("");
    setChannel("all");
    setStatus("all");
  }, []);

  const handleOpen = useCallback(
    (device: Device) => navigate(deviceDetailPath(device.id)),
    [navigate],
  );
  const handleHover = useCallback(
    (device: Device) => void prefetchDevice(device.id),
    [prefetchDevice],
  );
  const handleTestSend = useCallback(
    (device: Device) => navigate(sandboxPath(device.id)),
    [navigate],
  );
  const { onOpen: openConnectModal } = connectModal;
  const handleConnect = useCallback(
    (device: Device) => {
      setDeviceToConnect(device);
      openConnectModal();
    },
    [openConnectModal],
  );
  const handleDisconnect = useCallback(
    (device: Device) => {
      if (busyIds.has(device.id)) return;
      disconnect(device.id, {
        onSuccess: () =>
          showSuccess(t("list.disconnected", { name: device.name })),
      });
    },
    [busyIds, disconnect, showSuccess, t],
  );
  const { onOpen: openDeleteDialog, onClose: closeDeleteDialog } = deleteDialog;
  const handleDelete = useCallback(
    (device: Device) => {
      deleteConfirmedRef.current = false;
      setDeviceToDelete(device);
      openDeleteDialog();
    },
    [openDeleteDialog],
  );
  const handleConfirmDelete = useCallback(() => {
    if (!deviceToDelete || deleteConfirmedRef.current) return;
    deleteConfirmedRef.current = true;
    closeDeleteDialog();
    // Optimistic: the row leaves now and comes back if the API refuses it
    // (the mutation toasts the error).
    deleteDevice.mutate(deviceToDelete, {
      onSuccess: () =>
        showSuccess(t("list.deleted", { name: deviceToDelete.name })),
    });
  }, [closeDeleteDialog, deleteDevice, deviceToDelete, showSuccess, t]);

  const channelOptions = useMemo(
    () => [
      { value: "all" as const, label: t("list.filter.all") },
      ...DEVICE_TYPES.map((type) => ({
        value: type,
        label: tc(`deviceType.${type}`),
        icon: <DeviceTypeIcon type={type} />,
      })),
    ],
    [t, tc],
  );
  const statusOptions = useMemo(
    () => [
      { value: "all" as const, label: t("list.filter.all") },
      { value: "connected" as const, label: t("list.filter.connected") },
      { value: "disconnected" as const, label: t("list.filter.disconnected") },
    ],
    [t],
  );
  const layoutOptions = useMemo(
    () => [
      {
        value: "list" as const,
        label: t("list.layout.list"),
        icon: <FiList />,
      },
      {
        value: "grouped" as const,
        label: t("list.layout.grouped"),
        icon: <FiGrid />,
      },
    ],
    [t],
  );

  const failedEmpty = isError && devices.length === 0;

  return (
    <>
      <PageHeader
        icon={FiSmartphone}
        title={t("list.title")}
        description={t("list.description")}
        actions={
          <>
            <Box w={{ base: "full", md: "240px" }} role="search">
              <FilterBar
                size="sm"
                searchValue={search}
                onSearchChange={setSearch}
                searchPlaceholder={t("list.searchPlaceholder")}
                searchLabel={t("list.searchLabel")}
              />
            </Box>
            <FilterMenu
              label={t("list.filter.channel")}
              value={channel}
              allValue="all"
              options={channelOptions}
              onChange={setChannel}
              dataCy="devices-channel-filter"
            />
            <FilterMenu
              label={t("list.filter.status")}
              value={status}
              allValue="all"
              options={statusOptions}
              onChange={setStatus}
              dataCy="devices-status-filter"
            />
            <Button
              size="sm"
              onClick={createModal.onOpen}
              data-cy="devices-add"
            >
              <Icon boxSize={3.5}>
                <FiPlus />
              </Icon>
              {t("list.add")}
            </Button>
          </>
        }
      />

      {failedEmpty ? (
        <EmptyState
          icon={FiSmartphone}
          title={t("list.error.title")}
          description={t("list.error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void refetch()}
        />
      ) : !isLoading && devices.length === 0 ? (
        <EmptyState
          icon={FiSmartphone}
          title={t("list.empty.title")}
          description={t("list.empty.description")}
          actionLabel={t("list.add")}
          onAction={createModal.onOpen}
        />
      ) : (
        <Panel
          title={t("list.panelTitle")}
          actions={
            <SegmentedControl
              ariaLabel={t("list.layout.label")}
              value={layout}
              onChange={setLayout}
              options={layoutOptions}
            />
          }
          // Fills what the header leaves of the page; the table scrolls inside.
          flexGrow={1}
          flexBasis="0px"
          minH="360px"
        >
          {isLoading ? (
            <TableSkeleton rows={5} columns={4} />
          ) : (
            <DevicesTable
              devices={filtered}
              layout={layout}
              onOpen={handleOpen}
              onHover={handleHover}
              onConnect={handleConnect}
              onDisconnect={handleDisconnect}
              onTestSend={handleTestSend}
              onDelete={handleDelete}
              busyIds={busyIds}
              empty={
                <EmptyState
                  icon={FiSmartphone}
                  title={t("list.noResults.title")}
                  description={t("list.noResults.description")}
                  actionLabel={t("list.noResults.clear")}
                  onAction={clearFilters}
                  size="sm"
                />
              }
            />
          )}
        </Panel>
      )}

      <CreateDeviceModal
        isOpen={createModal.open}
        onClose={createModal.onClose}
      />
      {deviceToConnect ? (
        <QrConnectModal
          isOpen={connectModal.open}
          onClose={connectModal.onClose}
          deviceId={deviceToConnect.id}
          isPaired={isPaired(deviceToConnect)}
        />
      ) : null}
      <ConfirmDialog
        isOpen={deleteDialog.open}
        onClose={closeDeleteDialog}
        onConfirm={handleConfirmDelete}
        title={t("list.deleteConfirm.title", {
          name: deviceToDelete?.name ?? "",
        })}
        description={t("list.deleteConfirm.description")}
        confirmLabel={t("list.actions.delete")}
        isDanger
      />
    </>
  );
}
