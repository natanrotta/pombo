import { useCallback, useMemo, useState } from "react";
import { Button, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { DeviceType } from "@pingo/shared-types";
import { FiKey, FiPlus } from "@/shared/components/icons";
import { TableSkeleton } from "@/shared/components/skeletons/TableSkeleton";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import {
  DataTable,
  type DataTableColumn,
} from "@/shared/components/ui/DataTable";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { Notice } from "@/shared/components/ui/Notice";
import { Panel } from "@/shared/components/ui/Panel";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { Tag } from "@/shared/components/ui/Tag";
import { ToneTile } from "@/shared/components/ui/ToneTile";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime, formatShortDate } from "@/shared/utils/date";
import type { ApiToken } from "@/modules/account/domain/entities/ApiToken";
import {
  useApiTokens,
  useRevokeApiToken,
} from "@/modules/account/presentation/hooks/useApiTokens";

interface DeviceRef {
  id: string;
  name: string;
  type: DeviceType;
}

interface ApiTokensPanelProps {
  devices: DeviceRef[];
  onCreate: () => void;
  /** False while the devices load or fail: a token needs one. */
  canCreate: boolean;
  /** After a token is revoked, so nothing keeps showing its value. */
  onRevoked: (id: string) => void;
}

/**
 * "Tokens de acesso": each token with its scopes, its rule, its device and
 * whether it is used, and a revoke that asks first and works at once.
 */
export function ApiTokensPanel({
  devices,
  onCreate,
  canCreate,
  onRevoked,
}: ApiTokensPanelProps) {
  const { t } = useTranslation("settings");
  const { showSuccess } = useNotify();
  const tokensQuery = useApiTokens();
  const revokeToken = useRevokeApiToken();
  const [revoking, setRevoking] = useState<ApiToken | null>(null);

  const closeRevoke = useCallback(() => setRevoking(null), []);
  const confirmRevoke = useCallback(() => {
    if (!revoking) return;
    const { id } = revoking;
    revokeToken.mutate(id, {
      onSuccess: () => {
        setRevoking(null);
        onRevoked(id);
        showSuccess(t("apiToken.revoked"));
      },
    });
  }, [revoking, revokeToken, onRevoked, showSuccess, t]);

  const columns = useMemo<DataTableColumn<ApiToken>[]>(() => {
    const deviceOf = (token: ApiToken): DeviceRef | null =>
      devices.find(({ id }) => id === token.deviceIds[0]) ?? null;
    return [
      {
        key: "name",
        header: t("apiToken.columns.name"),
        width: "minmax(0, 1.5fr)",
        render: (token) => (
          <Flex direction="column" gap="1" minW={0} py="3">
            <Text fontSize="sm" fontWeight="semibold" truncate>
              {token.name}
            </Text>
            <Flex align="center" gap="1.5" wrap="wrap">
              <Text textStyle="mono" fontSize="xs" color="text.secondary">
                {token.prefix}
              </Text>
              {token.scopes.map((scope) => (
                <Tag key={scope}>{t(`apiToken.scope.${scope}`)}</Tag>
              ))}
            </Flex>
            {token.scopes.includes("send") ? (
              <Text fontSize="xs" color="text.muted">
                {t(`apiToken.ruleTag.${token.recipientRule}`)}
                {token.allowMediaUrls ? ` · ${t("apiToken.mediaUrls")}` : ""}
              </Text>
            ) : null}
          </Flex>
        ),
      },
      {
        key: "device",
        header: t("apiToken.columns.device"),
        render: (token) => {
          const device = deviceOf(token);
          if (token.deviceIds.length === 0) {
            return (
              <Text fontSize="sm" color="text.secondary">
                {t("apiToken.allDevices")}
              </Text>
            );
          }
          return device ? (
            <Flex align="center" gap="2" minW={0} color="text.secondary">
              <DeviceTypeIcon type={device.type} />
              <Text fontSize="sm" truncate>
                {device.name}
              </Text>
            </Flex>
          ) : (
            <Text fontSize="sm" color="text.muted">
              {t("apiToken.unknownDevice")}
            </Text>
          );
        },
      },
      {
        key: "usage",
        header: t("apiToken.columns.usage"),
        render: (token) => (
          <Flex direction="column" gap="0.5" align="flex-start">
            <StatusBadge
              status={token.lastUsedAt ? "success" : "neutral"}
              label={t(token.lastUsedAt ? "apiToken.inUse" : "apiToken.unused")}
            />
            <Text fontSize="xs" color="text.muted">
              {t("apiToken.createdAt", {
                date: formatShortDate(token.createdAt),
              })}
              {token.lastUsedAt
                ? ` · ${t("apiToken.lastUsedAt", {
                    date: formatDateTime(token.lastUsedAt),
                  })}`
                : ""}
            </Text>
          </Flex>
        ),
      },
      {
        key: "actions",
        header: (
          <Text as="span" srOnly>
            {t("apiToken.columns.actions")}
          </Text>
        ),
        // Fixed: the header cell is empty, so `auto` would size it apart from the rows.
        width: "96px",
        align: "end",
        render: (token) => (
          <Button
            size="xs"
            variant={"dangerOutline" as "outline"}
            aria-label={t("apiToken.revokeLabel", { name: token.name })}
            onClick={() => setRevoking(token)}
          >
            {t("apiToken.revoke")}
          </Button>
        ),
      },
    ];
  }, [devices, t]);

  const tokens = tokensQuery.data ?? [];

  return (
    <Panel
      data-cy="api-tokens-panel"
      flexShrink={0}
      title={t("apiToken.title")}
      description={t("apiToken.description")}
      icon={<ToneTile icon={FiKey} tone="info" />}
      actions={
        tokens.length > 0 ? (
          <Button
            size="xs"
            variant="outline"
            disabled={!canCreate}
            onClick={onCreate}
          >
            <Icon>
              <FiPlus />
            </Icon>
            {t("apiToken.new")}
          </Button>
        ) : null
      }
    >
      {tokensQuery.isPending ? (
        <TableSkeleton rows={3} columns={3} hasAvatar={false} />
      ) : tokensQuery.isError ? (
        <Flex p="4">
          <Notice tone="error" title={t("apiToken.error.title")}>
            {t("apiToken.error.description")}
          </Notice>
        </Flex>
      ) : tokens.length === 0 ? (
        <EmptyState
          size="sm"
          icon={FiKey}
          title={t("apiToken.empty.title")}
          description={t("apiToken.empty.description")}
          actionLabel={t("apiToken.empty.action")}
          onAction={canCreate ? onCreate : undefined}
        />
      ) : (
        <DataTable
          ariaLabel={t("apiToken.title")}
          columns={columns}
          rows={tokens}
          getRowId={(token) => token.id}
          rowHeight="64px"
          minWidth="640px"
        />
      )}

      <ConfirmDialog
        isOpen={revoking !== null}
        onClose={closeRevoke}
        onConfirm={confirmRevoke}
        title={t("apiToken.revokeConfirm.title")}
        description={t("apiToken.revokeConfirm.description", {
          name: revoking?.name ?? "",
        })}
        confirmLabel={t("apiToken.revokeConfirm.confirm")}
        isLoading={revokeToken.isPending}
        isDanger
      />
    </Panel>
  );
}
