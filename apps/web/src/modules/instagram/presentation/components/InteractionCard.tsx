import { memo } from "react";
import {
  Badge,
  Box,
  Button,
  Flex,
  Icon,
  Link,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiExternalLink,
  FiEye,
  FiEyeOff,
  FiLock,
  FiMessageCircle,
} from "@/shared/components/icons";
import type { MessageErrorReason } from "@pingo/shared-types";
import { formatDateTime } from "@/shared/utils/date";
import { messageErrorText } from "@/modules/official";
import type {
  InstagramInteraction,
  ReplyKind,
} from "@/modules/instagram/domain/entities/Instagram";
import { replyPhase } from "@/modules/instagram/presentation/utils/replyPhase";

interface InteractionCardProps {
  interaction: InstagramInteraction;
  /** Missing only until the list of devices is up to date. */
  deviceName: string | undefined;
  onReply: (interaction: InstagramInteraction, kind: ReplyKind) => void;
  onToggleHidden: (interaction: InstagramInteraction) => void;
  /** This one is being hidden or shown. */
  isHiding: boolean;
}

/** One comment or mention, its answers, and what can still be done about it.
 *  Every text here was written by somebody else: it is rendered as text. */
export const InteractionCard = memo(function InteractionCard({
  interaction,
  deviceName,
  onReply,
  onToggleHidden,
  isHiding,
}: InteractionCardProps) {
  const { t } = useTranslation("instagram");
  const { t: tOfficial } = useTranslation("official");
  const { kind, username, text, permalink, isHidden, replies } = interaction;

  return (
    <Box
      as="li"
      p={4}
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="xl"
      data-cy="instagram-interaction"
    >
      <Flex align="center" gap={2} wrap="wrap" mb={2}>
        <Badge variant="outline">{t(`kind.${kind}`)}</Badge>
        {isHidden && (
          <Badge
            bg="status.neutral.bg"
            color="status.neutral.fg"
            borderColor="status.neutral.border"
            borderWidth="1px"
          >
            {t("hidden")}
          </Badge>
        )}
        <Text textStyle="label" color="text.primary" wordBreak="break-all">
          {username ? `@${username}` : t("unknownUser")}
        </Text>
        <Text textStyle="numeric" fontSize="xs" color="text.muted" ml="auto">
          {formatDateTime(interaction.occurredAt)}
        </Text>
      </Flex>

      <Text
        fontSize="sm"
        color={text === null ? "text.muted" : "text.primary"}
        whiteSpace="pre-wrap"
        wordBreak="break-word"
      >
        {text ?? t("noText")}
      </Text>

      <Flex align="center" gap={3} wrap="wrap" mt={2}>
        {deviceName && (
          <Text textStyle="caption" color="text.muted">
            {t("device", { name: deviceName })}
          </Text>
        )}
        {permalink && (
          // Meta's own link to the post: opened apart, with no referrer.
          <Link
            href={permalink}
            target="_blank"
            rel="noopener noreferrer"
            textStyle="caption"
            color="text.link"
          >
            {t("openPost")}
            <Icon boxSize={3} aria-hidden="true">
              <FiExternalLink />
            </Icon>
          </Link>
        )}
      </Flex>

      {replies.length > 0 && (
        <Stack
          as="ul"
          listStyleType="none"
          gap={2}
          mt={3}
          pl={3}
          borderLeftWidth="2px"
          borderColor="border.subtle"
          aria-label={t("replies")}
        >
          {replies.map((reply) => {
            const phase = replyPhase(reply.status);
            return (
              <Box as="li" key={reply.id}>
                <Text textStyle="caption" color="text.muted">
                  {t(`replyKind.${reply.kind}`)} · {t(`replyPhase.${phase}`)}
                </Text>
                <Text
                  fontSize="sm"
                  color="text.secondary"
                  whiteSpace="pre-wrap"
                  wordBreak="break-word"
                >
                  {reply.text}
                </Text>
                {phase === "failed" && reply.errorReason && (
                  <Text textStyle="caption" color="status.error.fg">
                    {messageErrorText(
                      {
                        // A reason newer than this page reads as unknown there.
                        reason: reply.errorReason as MessageErrorReason,
                        code: null,
                      },
                      tOfficial,
                    )}
                  </Text>
                )}
              </Box>
            );
          })}
        </Stack>
      )}

      <Flex gap={2} wrap="wrap" mt={3}>
        <Button
          size="xs"
          variant="outline"
          disabled={!interaction.canReplyInPublic}
          onClick={() => onReply(interaction, "PUBLIC")}
        >
          <Icon>
            <FiMessageCircle />
          </Icon>
          {t("action.replyPublic")}
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={!interaction.canReplyInPrivate}
          onClick={() => onReply(interaction, "PRIVATE")}
        >
          <Icon>
            <FiLock />
          </Icon>
          {t("action.replyPrivate")}
        </Button>
        {interaction.canHide && (
          <Button
            size="xs"
            variant="ghost"
            loading={isHiding}
            onClick={() => onToggleHidden(interaction)}
          >
            <Icon>{isHidden ? <FiEye /> : <FiEyeOff />}</Icon>
            {t(isHidden ? "action.show" : "action.hide")}
          </Button>
        )}
      </Flex>
    </Box>
  );
});
