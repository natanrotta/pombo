import { useCallback, useMemo } from "react";
import { Box, Button, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  Link as RouterLink,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { ErrorCodes } from "@pingo/shared-types";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { AppError } from "@/core/errors/AppError";
import { FiFlask, FiLink, FiSmartphone } from "@/shared/components/icons";
import { DetailPageGuard } from "@/shared/components/ui/DetailPageGuard";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { PageTabs, type PageTabItem } from "@/shared/components/ui/PageTabs";
import {
  PAGE_GUTTER_TOP,
  PAGE_GUTTER_TOP_BLEED,
  PAGE_GUTTER_X,
  PAGE_GUTTER_X_BLEED,
} from "@/shared/constants/layout";
import { DeviceOverview } from "@/modules/devices/presentation/components/DeviceOverview";
import { DeviceSandboxTab } from "@/modules/devices/presentation/components/DeviceSandboxTab";
import { DeviceStatusBadge } from "@/modules/devices/presentation/components/DeviceStatusBadge";
import { DeviceWebhooksSection } from "@/modules/devices/presentation/components/DeviceWebhooksSection";
import { FailedWebhooksSection } from "@/modules/devices/presentation/components/FailedWebhooksSection";
import { WaitingChatsSection } from "@/modules/devices/presentation/components/WaitingChatsSection";
import { useDeviceDetail } from "@/modules/devices/presentation/hooks/useDevices";
import { DEVICE_CAPABILITIES } from "@/modules/devices/presentation/utils/deviceCapabilities";
import type { Device } from "@/modules/devices/domain/entities/Device";

const TABS = ["overview", "webhooks", "sandbox"] as const;
type DeviceTab = (typeof TABS)[number];

const isTab = (value: string | null): value is DeviceTab =>
  TABS.includes(value as DeviceTab);

/** One device: a header with the way back, and its tabs. The tab is in the
 *  URL (`?tab=`), so a link can open the device on one of them. */
export function DeviceDetailPage() {
  const { t } = useTranslation("devices");
  const { id = "" } = useParams();
  const { data: device, isLoading, error } = useDeviceDetail(id);

  return (
    <DetailPageGuard
      isLoading={isLoading}
      // A device that does not exist (or left) is not a failure to load.
      error={isMissing(error) ? undefined : error}
      entity={device}
      skeletonVariant="two-column"
      notFoundMessage={t("detail.notFound")}
    >
      {device && <DeviceDetail device={device} />}
    </DetailPageGuard>
  );
}

const isMissing = (error: unknown) =>
  error instanceof AppError &&
  (error.code === ErrorCodes.DEVICE_NOT_FOUND || error.statusCode === 404);

function DeviceDetail({ device }: { device: Device }) {
  const { t } = useTranslation("devices");
  const [params, setParams] = useSearchParams();
  // An Instagram account has nothing the Sandbox can send yet.
  const hasSandbox = DEVICE_CAPABILITIES[device.type].sendTypes.length > 0;
  const requested = params.get("tab");
  const tab: DeviceTab =
    isTab(requested) && (requested !== "sandbox" || hasSandbox)
      ? requested
      : "overview";

  const items = useMemo<PageTabItem[]>(
    () => [
      {
        value: "overview",
        label: t("detail.tabs.overview"),
        icon: <FiSmartphone />,
      },
      { value: "webhooks", label: t("detail.tabs.webhooks"), icon: <FiLink /> },
      ...(hasSandbox
        ? [
            {
              value: "sandbox",
              label: t("detail.tabs.sandbox"),
              icon: <FiFlask />,
            },
          ]
        : []),
    ],
    [hasSandbox, t],
  );

  const handleTab = useCallback(
    (value: string) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value === "overview") next.delete("tab");
          else next.set("tab", value);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  const inboxPath = `${ROUTE_PATHS.inbox}?${new URLSearchParams({ device: device.id })}`;

  return (
    <>
      <PageHeader
        icon={FiSmartphone}
        parent={{ label: t("list.title"), to: ROUTE_PATHS.devices }}
        title={device.name}
        actions={
          <>
            <DeviceStatusBadge status={device.status} />
            <Button asChild size="sm">
              <RouterLink to={inboxPath}>{t("detail.viewChats")}</RouterLink>
            </Button>
          </>
        }
      />
      <Box mx={PAGE_GUTTER_X_BLEED} mt={PAGE_GUTTER_TOP_BLEED} pb="10">
        <PageTabs
          items={items}
          value={tab}
          onChange={handleTab}
          ariaLabel={t("detail.tabs.label")}
          px={PAGE_GUTTER_X}
        >
          <Box px={PAGE_GUTTER_X} pt={PAGE_GUTTER_TOP}>
            {tab === "overview" ? (
              <DeviceOverview device={device} />
            ) : tab === "webhooks" ? (
              <Stack gap="4">
                <FailedWebhooksSection deviceId={device.id} />
                <DeviceWebhooksSection device={device} />
                <WaitingChatsSection device={device} />
              </Stack>
            ) : (
              <DeviceSandboxTab device={device} />
            )}
          </Box>
        </PageTabs>
      </Box>
    </>
  );
}
