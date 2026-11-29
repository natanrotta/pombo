import { memo } from "react";
import { Button, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiTrash2 } from "@/shared/components/icons";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { formatDateTime, formatShortDate } from "@/shared/utils/date";
import type { ApiToken } from "@/modules/account/domain/entities/ApiToken";

interface ApiTokenCardProps {
  token: ApiToken;
  /** The names of the devices it is limited to; empty = all of them. */
  deviceNames: string[];
  onRevoke: (id: string) => void;
}

/** A token and everything it may do. The clear token is never here: it is shown
 *  once, right after it is created (`ApiTokenRevealModal`). */
export const ApiTokenCard = memo(function ApiTokenCard({
  token,
  deviceNames,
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
          <Text textStyle="caption" color="text.secondary">
            {[
              deviceNames.length > 0
                ? deviceNames.join(", ")
                : t("apiToken.allDevices"),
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
