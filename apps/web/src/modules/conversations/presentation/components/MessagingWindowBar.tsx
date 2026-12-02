import { memo } from "react";
import { Button, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiClock } from "@/shared/components/icons";
import { Notice } from "@/shared/components/ui/Notice";
import type { MessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";

interface MessagingWindowBarProps extends MessagingWindow {
  /** Missing when not even a template can be sent. */
  onChooseTemplate?: () => void;
  /** Instagram has none: a closed window means nothing can be sent. */
  hasTemplates?: boolean;
}

/** How long anything can still be sent, or that only a template can. */
export const MessagingWindowBar = memo(function MessagingWindowBar({
  state,
  minutesLeft,
  isExpiring,
  onChooseTemplate,
  hasTemplates = true,
}: MessagingWindowBarProps) {
  const { t } = useTranslation("conversations");
  const { t: tOfficial } = useTranslation("official");

  if (state !== "open") {
    return (
      <Notice
        tone="info"
        title={t(hasTemplates ? "window.closedTitle" : "window.noTemplate.title")}
      >
        <Flex
          align={{ base: "flex-start", sm: "center" }}
          direction={{ base: "column", sm: "row" }}
          justify="space-between"
          gap={3}
        >
          {t(hasTemplates ? `window.${state}` : `window.noTemplate.${state}`)}
          {onChooseTemplate && (
            <Button size="xs" flexShrink={0} onClick={onChooseTemplate}>
              {tOfficial("action.choose_template")}
            </Button>
          )}
        </Flex>
      </Notice>
    );
  }

  const hours = Math.floor(minutesLeft / 60);
  const time =
    hours > 0
      ? t("window.hours", { hours, minutes: minutesLeft % 60 })
      : minutesLeft > 0
        ? t("window.minutes", { minutes: minutesLeft })
        : t("window.lessThanMinute");
  return (
    <Flex
      // A timer is not read aloud each time it changes.
      role="timer"
      align="center"
      gap={1.5}
      alignSelf="flex-start"
      px={2}
      py={1}
      borderRadius="md"
      bg={isExpiring ? "status.warning.bg" : "bg.muted"}
      color={isExpiring ? "status.warning.fg" : "text.muted"}
    >
      <Icon boxSize={3} aria-hidden="true">
        <FiClock />
      </Icon>
      <Text fontSize="xs">{t("window.open", { time })}</Text>
    </Flex>
  );
});
