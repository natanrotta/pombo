import { memo } from "react";
import { Box, Button, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiEye,
  FiEyeOff,
  FiInbox,
  FiMessageCircle,
} from "@/shared/components/icons";
import {
  replyPhase,
  type InstagramInteraction,
  type ReplyKind,
} from "@/modules/instagram";

interface InteractionActionsProps {
  interaction: InstagramInteraction;
  /** The answer being written is to this one, in this way. */
  target: ReplyKind | null;
  /** Must be stable. */
  onReply: (interaction: InstagramInteraction, kind: ReplyKind) => void;
  /** Must be stable. */
  onToggleHidden: (interaction: InstagramInteraction) => void;
  isHiding: boolean;
}

/**
 * Under an Instagram comment or mention: its answers so far, and what can
 * still be done about it. Answering picks it in the composer, in public or in
 * the Direct (once per comment, as Meta allows). Every text here was written
 * by somebody else: it is rendered as text.
 */
export const InteractionActions = memo(function InteractionActions({
  interaction,
  target,
  onReply,
  onToggleHidden,
  isHiding,
}: InteractionActionsProps) {
  const { t } = useTranslation("instagram");
  const { replies } = interaction;

  return (
    <Stack
      gap="1.5"
      alignSelf="center"
      w="full"
      maxW="420px"
      mt="1.5"
      data-cy="interaction-actions"
    >
      {replies.length > 0 ? (
        <Stack
          as="ul"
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
      ) : null}
      <Flex gap="1.5" wrap="wrap" justify="center" align="center">
        {interaction.isHidden ? (
          <Text
            as="span"
            px="2"
            py="0.5"
            borderRadius="full"
            fontSize="2xs"
            fontWeight="500"
            bg="status.neutral.bg"
            color="status.neutral.fg"
          >
            {t("hidden")}
          </Text>
        ) : null}
        <Button
          size="xs"
          variant="outline"
          bg="bg.panel"
          aria-pressed={target === "PUBLIC"}
          disabled={!interaction.canReplyInPublic}
          onClick={() => onReply(interaction, "PUBLIC")}
        >
          <Icon aria-hidden>
            <FiMessageCircle />
          </Icon>
          {t("action.replyPublic")}
        </Button>
        <Button
          size="xs"
          variant="outline"
          bg="bg.panel"
          aria-pressed={target === "PRIVATE"}
          disabled={!interaction.canReplyInPrivate}
          onClick={() => onReply(interaction, "PRIVATE")}
        >
          <Icon aria-hidden>
            <FiInbox />
          </Icon>
          {t("action.replyPrivate")}
        </Button>
        {interaction.canHide ? (
          <Button
            size="xs"
            variant="ghost"
            loading={isHiding}
            onClick={() => onToggleHidden(interaction)}
          >
            <Icon aria-hidden>
              {interaction.isHidden ? <FiEye /> : <FiEyeOff />}
            </Icon>
            {t(interaction.isHidden ? "action.show" : "action.hide")}
          </Button>
        ) : null}
      </Flex>
    </Stack>
  );
});
