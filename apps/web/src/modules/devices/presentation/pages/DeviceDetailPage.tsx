import { Suspense, useCallback, useMemo, type ReactNode } from "react";
import { Box, Button, HStack, Skeleton } from "@chakra-ui/react";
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
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { PageTabs, type PageTabItem } from "@/shared/components/ui/PageTabs";
import {
  PAGE_GUTTER_TOP,
  PAGE_GUTTER_TOP_BLEED,
  PAGE_GUTTER_X,
  PAGE_GUTTER_X_BLEED,
} from "@/shared/constants/layout";
import { DeviceOverview } from "@/modules/devices/presentation/components/DeviceOverview";
import { ReconnectButton } from "@/modules/devices/presentation/components/ReconnectButton";
import { DeviceStatusLabel } from "@/modules/devices/presentation/components/DeviceStatusBadge";
import { DeviceWebhooksTab } from "@/modules/devices/presentation/components/DeviceWebhooksTab";
import {
  useDeviceDetail,
  useWebhookDeliveries,
} from "@/modules/devices/presentation/hooks/useDevices";
import type { Device } from "@/modules/devices/domain/entities/Device";

const TABS = ["overview", "webhooks", "sandbox"] as const;
type DeviceTab = (typeof TABS)[number];

const isTab = (value: string | null): value is DeviceTab =>
  TABS.includes(value as DeviceTab);

interface DeviceDetailPageProps {
  /** The Sandbox tab, which belongs to the messaging module: the router
   *  composes it in. Without it, the device has no such tab. */
  renderSandbox?: (device: Device) => ReactNode;
}

/** One device: a header with the way back, and its tabs. The tab is in the
 *  URL (`?tab=`), so a link can open the device on one of them. */
export function DeviceDetailPage({ renderSandbox }: DeviceDetailPageProps) {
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
      {device && <DeviceDetail device={device} renderSandbox={renderSandbox} />}
    </DetailPageGuard>
  );
}

const isMissing = (error: unknown) =>
  error instanceof AppError &&
  (error.code === ErrorCodes.DEVICE_NOT_FOUND || error.statusCode === 404);

function DeviceDetail({
  device,
  renderSandbox,
}: { device: Device } & DeviceDetailPageProps) {
  const { t } = useTranslation("devices");
  const [params, setParams] = useSearchParams();
  // Every channel sends something (`CHANNEL_CAPABILITIES`).
  const hasSandbox = renderSandbox !== undefined;
  // A webhook nobody received puts a dot on its tab, wherever the user is.
  const { data: failed = [] } = useWebhookDeliveries(device.id);
  const hasFailures = failed.length > 0;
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
      {
        value: "webhooks",
        label: t("detail.tabs.webhooks"),
        icon: <FiLink />,
        hasAlert: hasFailures,
        alertLabel: t("detail.tabs.webhooksAlert"),
      },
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
    [hasFailures, hasSandbox, t],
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
        parent={{ label: t("list.title"), to: ROUTE_PATHS.devices }}
        leading={<DeviceTypeIcon type={device.type} boxSize={5} />}
        title={device.name}
        titleAfter={<DeviceStatusLabel status={device.status} />}
        actions={
          <HStack gap="2">
            {device.type !== "WHATSAPP" ? (
              <ReconnectButton
                device={device}
                variant="outline"
                data-cy="header-reconnect"
              />
            ) : null}
            <Button asChild size="sm">
              <RouterLink to={inboxPath}>{t("detail.viewChats")}</RouterLink>
            </Button>
          </HStack>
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
          {tab === "sandbox" ? (
            // The sandbox runs edge to edge: the form and the phone side by
            // side, with no card around them.
            <Box mb="-10">
              <Suspense fallback={<Skeleton h="560px" />}>
                {renderSandbox?.(device)}
              </Suspense>
            </Box>
          ) : (
            <Box px={PAGE_GUTTER_X} pt={PAGE_GUTTER_TOP}>
              {tab === "overview" ? (
                <DeviceOverview device={device} />
              ) : (
                <DeviceWebhooksTab device={device} />
              )}
            </Box>
          )}
        </PageTabs>
      </Box>
    </>
  );
}
