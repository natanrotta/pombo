import { memo } from "react";
import { Button, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiCheck, FiRepeat, FiX } from "@/shared/components/icons";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { formatDateTime } from "@/shared/utils/date";
import { formatPhoneDisplay } from "@/shared/utils/phone";
import { MessageStatusBadge } from "@/modules/messaging/presentation/components/MessageStatusBadge";
import type {
  ReviewAction,
  ReviewMessage,
} from "@/modules/messaging/domain/entities/Message";

interface ReviewMessageCardProps {
  message: ReviewMessage;
  deviceName: string;
  /** The action running on this message, if any. */
  pendingAction: ReviewAction | null;
  /** Another message is being handled. */
  disabled: boolean;
  onAction: (message: ReviewMessage, action: ReviewAction) => void;
}

/** One send that needs a person: who it goes to, what it says, and why. */
export const ReviewMessageCard = memo(function ReviewMessageCard({
  message,
  deviceName,
  pendingAction,
  disabled,
  onAction,
}: ReviewMessageCardProps) {
  const { t } = useTranslation("approvals");
  const { t: tSandbox } = useTranslation("sandbox");
  const { recipient, failureReason } = message;

  // The number is what identifies who gets it: a name is whatever they chose.
  const address = recipient.phone
    ? formatPhoneDisplay(recipient.phone)
    : recipient.jid;
  const isBusy = disabled || pendingAction !== null;

  return (
    <SectionCard data-cy="review-message">
      <Flex
        direction={{ base: "column", md: "row" }}
        justify="space-between"
        gap={4}
      >
        <Stack gap={2} minW={0} flex="1">
          <Flex gap={2} wrap="wrap" align="center">
            <MessageStatusBadge status={message.status} />
            {message.isFirstContact && (
              <StatusBadge status="warning" label={t("firstContact")} />
            )}
          </Flex>
          <Text textStyle="label" color="text.primary" wordBreak="break-word">
            {recipient.name ? `${recipient.name} · ${address}` : address}
          </Text>
          <Text
            color="text.primary"
            whiteSpace="pre-wrap"
            wordBreak="break-word"
          >
            {message.text ?? t("noText")}
          </Text>
          {failureReason && (
            <Text textStyle="caption" color="status.error.fg">
              {tSandbox(`failure.${failureReason}`, {
                defaultValue: failureReason,
              })}
            </Text>
          )}
          <Text textStyle="caption" color="text.muted">
            {[
              t(`type.${message.type}`),
              deviceName,
              t(`source.${message.source}`),
              formatDateTime(message.createdAt),
              ...(message.status === "HELD"
                ? [t("expires", { date: formatDateTime(message.expiresAt) })]
                : []),
            ].join(" · ")}
          </Text>
        </Stack>

        <Flex gap={2} align="flex-start" flexShrink={0}>
          {message.status === "HELD" ? (
            <>
              <Button
                variant="outline"
                disabled={isBusy}
                loading={pendingAction === "reject"}
                onClick={() => onAction(message, "reject")}
              >
                <Icon>
                  <FiX />
                </Icon>
                {t("actions.reject")}
              </Button>
              <Button
                disabled={isBusy}
                loading={pendingAction === "approve"}
                onClick={() => onAction(message, "approve")}
              >
                <Icon>
                  <FiCheck />
                </Icon>
                {t("actions.approve")}
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              disabled={isBusy}
              loading={pendingAction === "resend"}
              onClick={() => onAction(message, "resend")}
            >
              <Icon>
                <FiRepeat />
              </Icon>
              {t("actions.resend")}
            </Button>
          )}
        </Flex>
      </Flex>
    </SectionCard>
  );
});
