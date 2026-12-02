import { memo } from "react";
import {
  Badge,
  Box,
  Button,
  Flex,
  Icon,
  Image,
  Link,
  Skeleton,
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
import {
  replyPhase,
  usePostPreview,
  type InstagramInteraction,
  type PreviewSource,
  type ReplyKind,
} from "@/modules/instagram";
import { MessageBubbleFrame } from "@/modules/conversations/presentation/components/MessageBubbleFrame";
import { MessageReactions } from "@/modules/conversations/presentation/components/MessageReactions";
import { MessageText } from "@/modules/conversations/presentation/components/MessageText";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";

interface InstagramPostBubbleProps {
  deviceId: string;
  /** A `comment`, `mention` or `share`. */
  message: ChatMessage;
  /** What can still be done about a comment or a mention; absent until it is
   *  read, and for what came in a direct message. */
  interaction: InstagramInteraction | undefined;
  /** Must be stable. */
  onReply: (interaction: InstagramInteraction, kind: ReplyKind) => void;
  /** Must be stable. */
  onToggleHidden: (interaction: InstagramInteraction) => void;
  isHiding: boolean;
}

/** A comment, a mention or a shared post, with the picture of its post and,
 *  for a comment or a mention, its answers and what can be done about it.
 *  Every text here was written by somebody else: it is rendered as text. */
export const InstagramPostBubble = memo(function InstagramPostBubble({
  deviceId,
  message,
  interaction,
  onReply,
  onToggleHidden,
  isHiding,
}: InstagramPostBubbleProps) {
  const { t } = useTranslation("conversations");
  const { t: ti } = useTranslation("instagram");
  const post = message.content?.instagram?.post;
  const permalink = interaction?.permalink ?? post?.permalink ?? null;
  const preview = usePostPreview(deviceId, previewSource(message));
  const text = message.content?.text ?? interaction?.text ?? null;

  return (
    <MessageBubbleFrame
      fromMe={message.fromMe}
      sentAt={message.sentAt}
      status={message.status}
      isGroup={false}
      dataCy={`chat-${message.type}`}
      header={
        <Stack gap={1.5}>
          <Flex align="center" gap={2} wrap="wrap">
            <Icon boxSize={3.5} color="text.muted" aria-hidden="true">
              <FiMessageCircle />
            </Icon>
            <Text textStyle="caption" fontWeight="600" color="text.secondary">
              {t(`post.${headline(message, interaction)}`)}
            </Text>
            {interaction?.isHidden && (
              <Badge
                bg="status.neutral.bg"
                color="status.neutral.fg"
                borderColor="status.neutral.border"
                borderWidth="1px"
              >
                {ti("hidden")}
              </Badge>
            )}
          </Flex>
          {preview.isLoading && (
            <Skeleton h="160px" w="160px" borderRadius="md">
              <Text srOnly>{t("post.loading")}</Text>
            </Skeleton>
          )}
          {preview.url && (
            <Image
              src={preview.url}
              alt={t("post.picture")}
              maxH="240px"
              maxW="240px"
              objectFit="cover"
              borderRadius="md"
            />
          )}
          {preview.isUnavailable && (
            <Text textStyle="caption" color="text.muted">
              {t("post.unavailable")}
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
              {t("post.openPost")}
              <Icon boxSize={3} aria-hidden="true">
                <FiExternalLink />
              </Icon>
            </Link>
          )}
        </Stack>
      }
      footer={
        <>
          {interaction && interaction.replies.length > 0 && (
            <Stack
              as="ul"
              listStyleType="none"
              gap={1.5}
              pl={3}
              borderLeftWidth="2px"
              borderColor="border.subtle"
              aria-label={ti("replies")}
            >
              {interaction.replies.map((reply) => (
                <Box as="li" key={reply.id}>
                  <Text textStyle="caption" color="text.muted">
                    {ti(`replyKind.${reply.kind}`)} ·{" "}
                    {ti(`replyPhase.${replyPhase(reply.status)}`)}
                  </Text>
                  <Text
                    fontSize="sm"
                    color="text.secondary"
                    whiteSpace="pre-wrap"
                    wordBreak="break-word"
                  >
                    {reply.text}
                  </Text>
                </Box>
              ))}
            </Stack>
          )}
          {interaction && !message.fromMe && (
            <Flex gap={2} wrap="wrap">
              <Button
                size="xs"
                variant="outline"
                disabled={!interaction.canReplyInPublic}
                onClick={() => onReply(interaction, "PUBLIC")}
              >
                <Icon>
                  <FiMessageCircle />
                </Icon>
                {ti("action.replyPublic")}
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
                {ti("action.replyPrivate")}
              </Button>
              {interaction.canHide && (
                <Button
                  size="xs"
                  variant="ghost"
                  loading={isHiding}
                  onClick={() => onToggleHidden(interaction)}
                >
                  <Icon>{interaction.isHidden ? <FiEye /> : <FiEyeOff />}</Icon>
                  {ti(interaction.isHidden ? "action.show" : "action.hide")}
                </Button>
              )}
            </Flex>
          )}
          <MessageReactions reactions={message.reactions} />
        </>
      }
    >
      {text !== null && <MessageText text={text} plain />}
    </MessageBubbleFrame>
  );
});

/** The picture: a shared post or a story mention comes with the message, the
 *  post of a comment or a mention is asked to Meta. Not for our own answers. */
function previewSource(message: ChatMessage): PreviewSource | null {
  const post = message.content?.instagram?.post;
  if (message.type === "share" || post?.interactionId === undefined) {
    return message.content?.media
      ? { kind: "message", messageId: message.id }
      : null;
  }
  if (message.fromMe || !post.mediaId) return null;
  return { kind: "post", mediaId: post.mediaId };
}

type Headline =
  | "shared"
  | "ourComment"
  | "commented"
  | "commentedLive"
  | "commentedReel"
  | "mentioned"
  | "mentionedComment"
  | "mentionedStory";

function headline(
  message: ChatMessage,
  interaction: InstagramInteraction | undefined,
): Headline {
  const { content, type, fromMe } = message;
  if (type === "share") return "shared";
  if (type === "mention") {
    if (content?.instagram?.context === "story_mention")
      return "mentionedStory";
    return interaction?.commentId ? "mentionedComment" : "mentioned";
  }
  if (fromMe) return "ourComment";
  if (content?.instagram?.post?.kind === "LIVE_COMMENT") return "commentedLive";
  return content?.instagram?.post?.productType === "REELS"
    ? "commentedReel"
    : "commented";
}
