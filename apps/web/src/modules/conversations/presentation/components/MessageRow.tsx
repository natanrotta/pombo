import { memo, type ReactNode } from "react";
import { Box, chakra } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { ErrorCodes, type DeviceType } from "@pingo/shared-types";
import { apiUrl } from "@/core/http/apiUrl";
import { ChatBubble } from "@/shared/components/chat/ChatBubble";
import { ChatDaySeparator } from "@/shared/components/chat/ChatDaySeparator";
import { resolveBubbleKind } from "@/shared/components/chat/bubbleKind";
import { messageErrorText } from "@/modules/official";
import { usePostPreview, type PreviewSource } from "@/modules/instagram";
import { dayLabel } from "@/modules/conversations/presentation/utils/chatDates";
import { hasFailed } from "@/modules/conversations/presentation/utils/pendingSend";
import type { TimelineEntry } from "@/modules/conversations/presentation/utils/timeline";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";

/** The Instagram kinds drawn as a card of their post or story. */
const CARD_KINDS = new Set([
  "comment",
  "mention",
  "share",
  "story_reply",
  "story_mention",
]);

/** The file of a stored message, while the API can still give it. */
function storedSrc(message: ChatMessage): string | undefined {
  const { media } = message;
  if (!media || media.status === "failed" || media.status === "unavailable") {
    return undefined;
  }
  return apiUrl(`/media/${encodeURIComponent(media.id)}`);
}

/** The picture of what a card is about: a shared post or a story comes with
 *  the message, the post of a comment or a mention is asked to Meta. Never
 *  for our own answers. */
function previewSourceOf(message: ChatMessage): PreviewSource | null {
  const post = message.content?.instagram?.post;
  if (message.type === "share" || post?.interactionId === undefined) {
    return message.content?.media
      ? { kind: "message", messageId: message.id }
      : null;
  }
  if (message.fromMe || !post.mediaId) return null;
  return { kind: "post", mediaId: post.mediaId };
}

interface BubbleProps {
  entry: TimelineEntry;
  channel: DeviceType;
  errorText: string | undefined;
  onRetry: (() => void) | undefined;
}

function PlainBubble({ entry, channel, errorText, onRetry }: BubbleProps) {
  const { message, send } = entry;
  return (
    <ChatBubble
      message={message}
      channel={channel}
      isFirst={entry.isFirst}
      showAuthor={entry.showAuthor}
      mediaSrc={send ? (send.localSrc ?? undefined) : storedSrc(message)}
      errorText={errorText}
      onRetry={onRetry}
    />
  );
}

/** A card of Instagram, with the picture of its post read apart. */
function CardBubble({
  deviceId,
  ...props
}: BubbleProps & { deviceId: string }) {
  const preview = usePostPreview(
    deviceId,
    previewSourceOf(props.entry.message),
  );
  const { message } = props.entry;
  return (
    <ChatBubble
      message={message}
      channel={props.channel}
      isFirst={props.entry.isFirst}
      showAuthor={props.entry.showAuthor}
      mediaSrc={storedSrc(message)}
      previewSrc={preview.url ?? undefined}
      errorText={props.errorText}
      onRetry={props.onRetry}
    />
  );
}

interface MessageRowProps {
  entry: TimelineEntry;
  deviceId: string;
  channel: DeviceType;
  /** Today, for the label of the day. */
  now: Date;
  /** Must be stable. */
  onRetry: (key: string) => void;
  /** Must be stable. */
  onDiscard: (key: string) => void;
  /** Under the bubble: what can be done about it (an Instagram comment's
   *  answers, later a message's actions). */
  actions?: ReactNode;
}

/**
 * One line of the conversation: the day above the first of its day, then the
 * bubble, with the air of the prototype (10px between runs, 2px within one).
 * A message written here that failed offers to try again and to discard it;
 * a stored one of ours says why it failed. Its height comes from its content
 * only (the picture's place is kept before it loads), so the list measures it
 * once.
 */
export const MessageRow = memo(function MessageRow({
  entry,
  deviceId,
  channel,
  now,
  onRetry,
  onDiscard,
  actions,
}: MessageRowProps) {
  const { t } = useTranslation("conversations");
  const { t: to } = useTranslation("official");
  const { message, send } = entry;
  const isCard = CARD_KINDS.has(resolveBubbleKind(message, channel));

  let errorText: string | undefined;
  let retry: (() => void) | undefined;
  if (send && hasFailed(send)) {
    // Outside the 24 h window the same message fails again: only a model
    // (official) or the comment (Instagram) goes, so there is no retry.
    const isWindowClosed =
      send.phase === "refused" && send.errorCode === ErrorCodes.WINDOW_CLOSED;
    errorText =
      send.phase === "unknown"
        ? t("send.unknown")
        : send.phase === "failed"
          ? t("send.notDelivered")
          : isWindowClosed
            ? t(
                channel === "WHATSAPP_OFFICIAL"
                  ? "send.windowClosed.template"
                  : "send.windowClosed.direct",
              )
            : send.errorCode === ErrorCodes.TOO_MANY_REQUESTS
              ? t("send.rateLimited")
              : t("send.refused");
    retry = isWindowClosed ? undefined : () => onRetry(entry.key);
  } else if (!send && message.fromMe && message.error) {
    errorText = messageErrorText(message.error, to);
  }

  const bubbleProps: BubbleProps = {
    entry,
    channel,
    errorText,
    onRetry: retry,
  };

  return (
    <Box
      px="6"
      // Padding, not margin: the list measures the line's own box.
      pt={entry.startsDay ? undefined : entry.isFirst ? "10px" : "2px"}
      display="flex"
      flexDirection="column"
      data-cy="chat-row"
    >
      {entry.startsDay ? (
        <ChatDaySeparator label={dayLabel(message.sentAt, t, now)} />
      ) : null}
      {isCard ? (
        <CardBubble deviceId={deviceId} {...bubbleProps} />
      ) : (
        <PlainBubble {...bubbleProps} />
      )}
      {send && hasFailed(send) ? (
        <chakra.button
          type="button"
          alignSelf="flex-end"
          mt="0.5"
          fontSize="xs"
          color="text.muted"
          borderRadius="2xs"
          _hover={{ color: "text.primary", textDecoration: "underline" }}
          _focusVisible={{
            outline: "2px solid",
            outlineColor: "border.focus",
            outlineOffset: "2px",
          }}
          onClick={() => onDiscard(entry.key)}
          data-cy="send-discard"
        >
          {t("send.discard")}
        </chakra.button>
      ) : null}
      {actions}
    </Box>
  );
});
