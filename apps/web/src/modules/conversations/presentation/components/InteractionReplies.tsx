import { memo, useId, useState } from "react";
import { Box, chakra, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiChevronDown } from "@/shared/components/icons";
import { replyPhase, type InstagramInteraction } from "@/modules/instagram";

interface InteractionRepliesProps {
  interaction: InstagramInteraction;
}

/**
 * Under an Instagram comment or mention, one quiet line: "Oculto" when it is
 * hidden, and "N respostas", which shows its answers so far. What can be done
 * about it is in the menu of its bubble. Nothing when there is nothing to
 * say. Every text here was written by somebody else: rendered as text.
 */
export const InteractionReplies = memo(function InteractionReplies({
  interaction,
}: InteractionRepliesProps) {
  const { t } = useTranslation("instagram");
  const [isOpen, setIsOpen] = useState(false);
  const listId = useId();
  const { replies } = interaction;
  if (replies.length === 0 && !interaction.isHidden) return null;

  return (
    <Stack
      gap="1"
      alignSelf="flex-start"
      maxW="min(420px, 100%)"
      mt="1"
      data-cy="interaction-replies"
    >
      <Flex gap="2" align="center" fontSize="2xs" color="chat.meta">
        {interaction.isHidden ? (
          <Text
            as="span"
            px="2"
            py="0.5"
            borderRadius="full"
            fontWeight="500"
            bg="status.neutral.bg"
            color="status.neutral.fg"
          >
            {t("hidden")}
          </Text>
        ) : null}
        {replies.length > 0 ? (
          <chakra.button
            type="button"
            display="inline-flex"
            alignItems="center"
            gap="1"
            fontWeight="500"
            borderRadius="2xs"
            aria-expanded={isOpen}
            aria-controls={listId}
            onClick={() => setIsOpen((open) => !open)}
            _hover={{ color: "text.primary" }}
            _focusVisible={{
              outline: "2px solid",
              outlineColor: "border.focus",
              outlineOffset: "2px",
            }}
          >
            {t("repliesCount", { count: replies.length })}
            <Icon
              boxSize="3"
              aria-hidden
              transform={isOpen ? "rotate(180deg)" : undefined}
            >
              <FiChevronDown />
            </Icon>
          </chakra.button>
        ) : null}
      </Flex>
      <Stack
        as="ul"
        id={listId}
        hidden={!isOpen}
        display={isOpen ? "flex" : "none"}
        listStyleType="none"
        gap="1.5"
        ps="3"
        borderStartWidth="2px"
        borderColor="chat.in-border"
        aria-label={t("replies")}
      >
        {replies.map((reply) => (
          <Box as="li" key={reply.id}>
            <Text fontSize="2xs" color="chat.meta">
              {t(`replyKind.${reply.kind}`)} ·{" "}
              {t(`replyPhase.${replyPhase(reply.status)}`)}
            </Text>
            <Text
              fontSize="sm"
              color="chat.text"
              whiteSpace="pre-wrap"
              wordBreak="break-word"
            >
              {reply.text}
            </Text>
          </Box>
        ))}
      </Stack>
    </Stack>
  );
});
