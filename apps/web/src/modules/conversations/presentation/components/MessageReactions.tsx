import { memo, useMemo } from "react";
import { Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { MessageReactionDTO } from "@pingo/shared-types";
import { Tooltip } from "@/components/ui/tooltip";
import { groupReactions } from "@/modules/conversations/presentation/utils/groupReactions";

interface MessageReactionsProps {
  reactions: MessageReactionDTO[];
}

/** The reactions to a message, under it: how many of each emoji, and who
 *  (on hover). The names are somebody else's text: shown as plain text. */
export const MessageReactions = memo(function MessageReactions({
  reactions,
}: MessageReactionsProps) {
  const { t } = useTranslation("conversations");
  const groups = useMemo(
    () => groupReactions(reactions, t("reactions.you"), t("reactions.someone")),
    [reactions, t],
  );
  if (groups.length === 0) return null;

  return (
    <Flex
      as="ul"
      listStyleType="none"
      wrap="wrap"
      gap={1}
      aria-label={t("reactions.label")}
      data-cy="message-reactions"
    >
      {groups.map(({ emoji, names, hasMine }) => {
        const label = t("reactions.chip", { emoji, names: names.join(", ") });
        return (
          <Tooltip
            key={emoji}
            content={label}
            contentProps={{ fontSize: "xs" }}
            openDelay={300}
            showArrow
          >
            <Flex
              as="li"
              align="center"
              gap={1}
              px={1.5}
              borderRadius="full"
              borderWidth="1px"
              borderColor={hasMine ? "border.focus" : "border.subtle"}
              bg={hasMine ? "bg.active" : "bg.surface"}
              tabIndex={0}
              aria-label={label}
              data-cy="message-reaction"
              data-mine={hasMine || undefined}
            >
              <Text as="span" fontSize="sm" lineHeight="short" aria-hidden>
                {emoji}
              </Text>
              {names.length > 1 && (
                <Text
                  as="span"
                  textStyle="numeric"
                  fontSize="2xs"
                  color="text.secondary"
                  aria-hidden
                >
                  {names.length}
                </Text>
              )}
            </Flex>
          </Tooltip>
        );
      })}
    </Flex>
  );
});
