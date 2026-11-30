import { memo } from "react";
import { Button, chakra, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { MetaErrorAction } from "@pingo/shared-types";
import { FiAlertCircle, FiInfo } from "@/shared/components/icons";
import {
  messageErrorText,
  type MessageError as ErrorDetails,
} from "@/modules/official";

interface MessageErrorProps {
  error: ErrorDetails;
  /** Somebody else sent it: there is nothing to do about it here. */
  isReceived: boolean;
  onAction?: (action: MetaErrorAction) => void;
}

/** Why a message failed, or arrived broken, inside its bubble: a text for
 *  everybody, what to do, and the details for who investigates. */
export const MessageError = memo(function MessageError({
  error,
  isReceived,
  onAction,
}: MessageErrorProps) {
  const { t } = useTranslation("official");
  const { action, code, details, reason } = error;

  return (
    <Stack gap={1.5} py={1} data-cy="message-error">
      <Flex
        align="flex-start"
        gap={1.5}
        color={isReceived ? "text.muted" : "status.error.fg"}
      >
        <Icon boxSize={3.5} mt="1px" flexShrink={0} aria-hidden="true">
          {isReceived ? <FiInfo /> : <FiAlertCircle />}
        </Icon>
        <Text textStyle="caption" color="inherit">
          {messageErrorText(error, t, isReceived)}
        </Text>
      </Flex>
      {action && onAction && !isReceived && (
        <Button
          size="xs"
          variant="outline"
          alignSelf="flex-start"
          onClick={() => onAction(action)}
        >
          {t(`action.${action}`)}
        </Button>
      )}
      <chakra.details textStyle="caption" color="text.muted">
        <chakra.summary cursor="pointer">{t("technical.title")}</chakra.summary>
        <Stack gap={0.5} mt={1} wordBreak="break-word">
          {code !== null && <span>{t("technical.code", { code })}</span>}
          <span>{t("technical.reason", { reason })}</span>
          {details && <span>{details}</span>}
        </Stack>
      </chakra.details>
    </Stack>
  );
});
