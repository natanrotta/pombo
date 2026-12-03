import { chakra, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiAlertCircle, FiRefreshCw } from "@/shared/components/icons";

interface BubbleFailureProps {
  /** Why, worded by the caller from `message.error.reason`. */
  errorText?: string;
  onRetry?: () => void;
}

/** The red line under a message we could not send: what happened and, when
 *  the caller can, a retry. */
export function BubbleFailure({ errorText, onRetry }: BubbleFailureProps) {
  const { t } = useTranslation("common");

  return (
    <chakra.span
      data-cy="bubble-failure"
      role="status"
      display="flex"
      alignItems="center"
      gap="1.5"
      mt="1"
      alignSelf="flex-end"
      fontSize="xs"
      color="status.error.fg"
    >
      <Icon boxSize="3.5" aria-hidden>
        <FiAlertCircle />
      </Icon>
      <chakra.span>
        {errorText ? `${t("chat.failed")} · ${errorText}` : t("chat.failed")}
      </chakra.span>
      {onRetry ? (
        <chakra.button
          type="button"
          onClick={onRetry}
          display="inline-flex"
          alignItems="center"
          gap="1"
          ms="1"
          fontWeight="500"
          borderRadius="2xs"
          _hover={{ textDecoration: "underline" }}
          _focusVisible={{
            outline: "2px solid",
            outlineColor: "border.brand",
            outlineOffset: "2px",
          }}
        >
          <Icon boxSize="3" aria-hidden>
            <FiRefreshCw />
          </Icon>
          {t("actions.retry")}
        </chakra.button>
      ) : null}
    </chakra.span>
  );
}
