import { memo } from "react";
import { Button, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiTrash2 } from "@/shared/components/icons";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { formatDateTime, formatShortDate } from "@/shared/utils/date";
import type { Device } from "@/modules/devices";
import type { ApiToken } from "@/modules/account/domain/entities/ApiToken";

interface ApiTokenCardProps {
  token: ApiToken;
  /** The devices it is limited to; empty = all of them. One that was deleted
   *  still limits it, and is `null`. */
  devices: (Pick<Device, "name" | "type"> | null)[];
  onRevoke: (id: string) => void;
}

/** A token and everything it may do. The clear token is never here: it is shown
 *  once, right after it is created (`ApiTokenRevealModal`). */
export const ApiTokenCard = memo(function ApiTokenCard({
  token,
  devices,
  onRevoke,
}: ApiTokenCardProps) {
  const { t } = useTranslation("settings");

  return (
    <SectionCard data-cy="api-token">
      <Flex
        direction={{ base: "column", md: "row" }}
        justify="space-between"
        align={{ base: "stretch", md: "flex-start" }}
        gap={3}
      >
        <Stack gap={1.5} minW={0}>
          <Flex align="center" gap={2} wrap="wrap">
            <Text textStyle="title" color="text.primary" wordBreak="break-word">
              {token.name}
            </Text>
            {token.scopes.map((scope) => (
              <StatusBadge
                key={scope}
                status={scope === "send" ? "info" : "neutral"}
                label={t(`apiToken.scope.${scope}`)}
              />
            ))}
          </Flex>
          <Text
            as="code"
            textStyle="numeric"
            fontSize="sm"
            color="text.secondary"
          >
            {token.prefix}
          </Text>
          {devices.length > 0 && (
            <Flex
              columnGap={3}
              rowGap={1}
              wrap="wrap"
              textStyle="caption"
              color="text.secondary"
            >
              {devices.map((device, index) => (
                // Two can be deleted, and a token never changes.
                <Flex as="span" key={index} align="center" gap={1}>
                  {device && (
                    <DeviceTypeIcon type={device.type} boxSize={3.5} />
                  )}
                  {device?.name ?? t("apiToken.unknownDevice")}
                </Flex>
              ))}
            </Flex>
          )}
          <Text textStyle="caption" color="text.secondary">
            {[
              ...(devices.length === 0 ? [t("apiToken.allDevices")] : []),
              ...(token.scopes.includes("send")
                ? [
                    token.allowedRecipients.length > 0
                      ? t("apiToken.recipients", {
                          count: token.allowedRecipients.length,
                        })
                      : t("apiToken.anyRecipient"),
                    ...(token.allowMediaUrls ? [t("apiToken.mediaUrls")] : []),
                  ]
                : []),
            ].join(" · ")}
          </Text>
          <Text textStyle="caption" color="text.muted">
            {t("apiToken.createdAtValue", {
              date: formatShortDate(token.createdAt),
            })}
            {" · "}
            {token.lastUsedAt
              ? t("apiToken.lastUsedAtValue", {
                  date: formatDateTime(token.lastUsedAt),
                })
              : t("apiToken.neverUsed")}
          </Text>
        </Stack>
        <Button
          variant={"dangerOutline" as "outline"}
          alignSelf="flex-start"
          flexShrink={0}
          onClick={() => onRevoke(token.id)}
        >
          <Icon>
            <FiTrash2 />
          </Icon>
          {t("apiToken.revoke")}
        </Button>
      </Flex>
    </SectionCard>
  );
});
