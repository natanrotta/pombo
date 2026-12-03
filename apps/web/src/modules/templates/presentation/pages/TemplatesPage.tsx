import { useCallback, useMemo, useState } from "react";
import { Box, Button, Icon, useDisclosure } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ACCOUNT_TEMPLATES_LIMIT } from "@pingo/shared-types";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import {
  FiFileText,
  FiGrid,
  FiHelpCircle,
  FiList,
  FiPlus,
  FiSearch,
} from "@/shared/components/icons";
import { TableSkeleton } from "@/shared/components/skeletons/TableSkeleton";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import { FilterMenu } from "@/shared/components/ui/FilterMenu";
import { Notice } from "@/shared/components/ui/Notice";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { Panel } from "@/shared/components/ui/Panel";
import { SegmentedControl } from "@/shared/components/ui/SegmentedControl";
import { useDebounce } from "@/shared/hooks/useDebounce";
import { DEVICE_CAPABILITIES, useDevicesList } from "@/modules/devices";
import { accountErrorText } from "@/modules/official";
import type { AccountTemplate } from "@/modules/templates/domain/entities/Template";
import { TemplateDetailModal } from "@/modules/templates/presentation/components/TemplateDetailModal";
import { TemplateRulesDrawer } from "@/modules/templates/presentation/components/TemplateRulesDrawer";
import { TemplateSyncLine } from "@/modules/templates/presentation/components/TemplateSyncLine";
import {
  TemplatesTable,
  type TemplatesLayout,
} from "@/modules/templates/presentation/components/TemplatesTable";
import {
  useAccountTemplates,
  useSyncAccountTemplates,
} from "@/modules/templates/presentation/hooks/useTemplates";
import {
  ALL,
  filterAccountTemplates,
  languagesOf,
  metaManagerUrl,
  NO_FILTERS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_STATUS_FILTERS,
  type TemplateStatusFilter,
} from "@/modules/templates/presentation/utils/accountTemplates";
import { languageName } from "@/modules/templates/presentation/utils/languageName";
import { isSyncStalled } from "@/modules/templates/presentation/utils/syncPolling";
import { TEMPLATES_DEVICE_PARAM } from "@/modules/templates/presentation/utils/templatesPath";

/**
 * Modelos: the templates of every official device of the account, imported
 * from Meta, which also imports them by itself every few hours. Filtered by
 * device (in the URL, because other screens link to it), status, category and
 * language, searched by name and text, in one list or by category. A row opens
 * the template with its preview; "Novo modelo" opens Meta's manager, where
 * templates are made.
 */
export function TemplatesPage() {
  const { t, i18n } = useTranslation("templates");
  const { t: tc } = useTranslation("common");
  const { t: tOfficial } = useTranslation("official");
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
  const requested = params.get(TEMPLATES_DEVICE_PARAM);
  // A link to a device that is gone, or is not official, shows them all.
  const device = devices.find(({ id }) => id === requested) ?? null;
  const deviceId = device?.id ?? null;

  const catalogQuery = useAccountTemplates(
    deviceId,
    devicesQuery.isSuccess && devices.length > 0,
  );
  const catalog = catalogQuery.data;
  const syncTemplates = useSyncAccountTemplates();
  // Not followed any more: the button asks again how it is.
  const isStalled = isSyncStalled(catalog?.sync, catalogQuery.dataUpdatedAt);
  const isSyncing =
    (syncTemplates.isPending && syncTemplates.variables === deviceId) ||
    (catalog?.sync?.status === "RUNNING" && !isStalled);
  const startSync = useCallback(
    () => syncTemplates.mutate(deviceId),
    [syncTemplates, deviceId],
  );

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 250);
  const [status, setStatus] = useState<TemplateStatusFilter>(ALL);
  const [category, setCategory] = useState<string>(ALL);
  const [language, setLanguage] = useState<string>(ALL);
  const [layout, setLayout] = useState<TemplatesLayout>("list");
  const rules = useDisclosure();
  const detail = useDisclosure();
  // Kept after the modal closes: it is still on screen while it leaves.
  const [opened, setOpened] = useState<AccountTemplate | null>(null);

  const all = useMemo(() => catalog?.templates ?? [], [catalog]);
  const filtered = useMemo(
    () =>
      filterAccountTemplates(all, {
        ...NO_FILTERS,
        search: debouncedSearch,
        status,
        category,
        language,
      }),
    [all, debouncedSearch, status, category, language],
  );

  const setDevice = useCallback(
    (id: string) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (id === ALL) next.delete(TEMPLATES_DEVICE_PARAM);
          else next.set(TEMPLATES_DEVICE_PARAM, id);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const clearFilters = useCallback(() => {
    setSearch("");
    setStatus(ALL);
    setCategory(ALL);
    setLanguage(ALL);
    setDevice(ALL);
  }, [setDevice]);

  const { onOpen: openDetail } = detail;
  const handleOpen = useCallback(
    (template: AccountTemplate) => {
      setOpened(template);
      openDetail();
    },
    [openDetail],
  );

  const handleNewTemplate = useCallback(() => {
    // Of the WABA in view, when there is only one.
    const wabas = new Set(all.map(({ wabaId }) => wabaId));
    const wabaId = wabas.size === 1 ? [...wabas][0]! : null;
    window.open(metaManagerUrl(wabaId), "_blank", "noopener,noreferrer");
  }, [all]);

  const deviceOptions = useMemo(
    () => [
      { value: ALL, label: t("filter.allDevices") },
      ...devices.map(({ id, name, type }) => ({
        value: id,
        label: name,
        icon: <DeviceTypeIcon type={type} />,
      })),
    ],
    [devices, t],
  );
  const statusOptions = useMemo(
    () =>
      TEMPLATE_STATUS_FILTERS.map((value) => ({
        value,
        label: t(`filter.status.${value}`),
      })),
    [t],
  );
  const categoryOptions = useMemo(
    () => [
      { value: ALL, label: t("filter.allCategories") },
      ...TEMPLATE_CATEGORIES.map((value) => ({
        value,
        label: t("filter.withCount", {
          label: t(`category.${value}`),
          count: all.filter((template) => template.category === value).length,
        }),
      })),
    ],
    [all, t],
  );
  const languageOptions = useMemo(
    () => [
      { value: ALL, label: t("filter.allLanguages") },
      ...languagesOf(all).map((value) => ({
        value,
        label: `${languageName(value, i18n.language)} (${value})`,
      })),
    ],
    [all, i18n.language, t],
  );
  const layoutOptions = useMemo(
    () => [
      { value: "list" as const, label: t("layout.list"), icon: <FiList /> },
      {
        value: "category" as const,
        label: t("layout.category"),
        icon: <FiGrid />,
      },
    ],
    [t],
  );

  // The newest copy, after an import or a webhook changed it.
  const shown = opened
    ? (all.find(({ id }) => id === opened.id) ?? opened)
    : null;
  const namesById = useMemo(
    () => new Map(devices.map(({ id, name }) => [id, name])),
    [devices],
  );
  const testDeviceId = shown
    ? deviceId && shown.deviceIds.includes(deviceId)
      ? deviceId
      : (shown.deviceIds.find((id) => namesById.has(id)) ?? null)
    : null;

  const renderBody = () => {
    if (catalogQuery.isLoading || !catalog) {
      return catalogQuery.isError ? (
        <EmptyState
          icon={FiFileText}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void catalogQuery.refetch()}
          size="sm"
        />
      ) : (
        <TableSkeleton rows={6} columns={5} />
      );
    }
    if (all.length === 0) {
      return (
        <EmptyState
          icon={FiFileText}
          title={t("empty.title")}
          description={t(isSyncing ? "empty.syncing" : "empty.description")}
          actionLabel={isSyncing ? undefined : t("sync.action")}
          onAction={startSync}
          size="sm"
        />
      );
    }
    return (
      <TemplatesTable
        templates={filtered}
        layout={layout}
        onOpen={handleOpen}
        empty={
          <EmptyState
            icon={FiSearch}
            title={t("noResults.title")}
            description={t("noResults.description")}
            actionLabel={t("noResults.clear")}
            onAction={clearFilters}
            size="sm"
          />
        }
      />
    );
  };

  const renderContent = () => {
    if (devicesQuery.isLoading) return <TableSkeleton rows={6} columns={5} />;
    if (devices.length === 0) {
      // Not "you have no official device": only the list failed.
      return devicesQuery.isError ? (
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
      );
    }
    const failedSync = catalog?.sync?.status === "FAILED" && !isSyncing;
    return (
      <Panel
        title={device?.name ?? t("filter.allDevices")}
        icon={<DeviceTypeIcon type="WHATSAPP_OFFICIAL" boxSize={6} />}
        description={
          <TemplateSyncLine
            sync={catalog?.sync ?? null}
            isSyncing={isSyncing}
            isStalled={isStalled}
            onSync={startSync}
          />
        }
        actions={
          <>
            <FilterMenu
              label={t("filter.device")}
              value={deviceId ?? ALL}
              allValue={ALL}
              options={deviceOptions}
              onChange={setDevice}
              dataCy="templates-device-filter"
            />
            <FilterMenu
              label={t("filter.statusLabel")}
              value={status}
              allValue={ALL}
              options={statusOptions}
              onChange={setStatus}
              dataCy="templates-status-filter"
            />
            <FilterMenu
              label={t("filter.category")}
              value={category}
              allValue={ALL}
              options={categoryOptions}
              onChange={setCategory}
              dataCy="templates-category-filter"
            />
            <FilterMenu
              label={t("filter.language")}
              value={language}
              allValue={ALL}
              options={languageOptions}
              onChange={setLanguage}
              dataCy="templates-language-filter"
            />
            <Box ms="2.5">
              <SegmentedControl
                ariaLabel={t("layout.label")}
                value={layout}
                onChange={setLayout}
                options={layoutOptions}
              />
            </Box>
          </>
        }
        // Fills what the header leaves of the page; the table scrolls inside.
        flexGrow={1}
        flexBasis="0px"
        minH="360px"
      >
        {failedSync && (
          <Box px="4" pt="3">
            <Notice tone="error" title={t("sync.failed")}>
              {accountErrorText(
                catalog?.sync?.errorReason ?? null,
                tOfficial,
              ) ?? t("sync.failedDescription")}
            </Notice>
          </Box>
        )}
        {catalog?.truncated && (
          <Box px="4" pt="3">
            <Notice
              tone="info"
              title={t("truncated.title", {
                limit: ACCOUNT_TEMPLATES_LIMIT.toLocaleString(i18n.language),
              })}
            >
              {t("truncated.description")}
            </Notice>
          </Box>
        )}
        {renderBody()}
      </Panel>
    );
  };

  return (
    <>
      <PageHeader
        icon={FiFileText}
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Box w={{ base: "full", md: "240px" }} role="search">
              <FilterBar
                size="sm"
                searchValue={search}
                onSearchChange={setSearch}
                searchPlaceholder={t("searchPlaceholder")}
                searchLabel={t("searchLabel")}
              />
            </Box>
            <Button
              variant="outline"
              size="sm"
              onClick={rules.onOpen}
              aria-label={t("rules.title")}
              aria-expanded={rules.open}
            >
              <Icon boxSize={3.5} aria-hidden>
                <FiHelpCircle />
              </Icon>
              {t("rules.open")}
            </Button>
            <Button size="sm" onClick={handleNewTemplate}>
              <Icon boxSize={3.5} aria-hidden>
                <FiPlus />
              </Icon>
              {t("newTemplate")}
            </Button>
          </>
        }
      />

      {renderContent()}

      <TemplateRulesDrawer isOpen={rules.open} onClose={rules.onClose} />
      {shown ? (
        <TemplateDetailModal
          key={shown.id}
          template={shown}
          isOpen={detail.open}
          onClose={detail.onClose}
          deviceId={testDeviceId}
          deviceNames={shown.deviceIds.flatMap((id) => namesById.get(id) ?? [])}
        />
      ) : null}
    </>
  );
}
