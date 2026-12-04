import { memo, useEffect, useRef, type ReactNode } from "react";
import { Box, chakra } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { ErrorCodes, type DeviceType } from "@pingo/shared-types";
import { apiUrl } from "@/core/http/apiUrl";
import { ChatBubble } from "@/shared/components/chat/ChatBubble";
import type { BubbleQuoteData } from "@/shared/components/chat/BubbleQuote";
import { ChatDaySeparator } from "@/shared/components/chat/ChatDaySeparator";
import {
  MessageActionBar,
  type MessageMenuItem,
} from "@/shared/components/chat/MessageActionBar";
import { resolveBubbleKind } from "@/shared/components/chat/bubbleKind";
import { FiInbox, FiMessageCircle } from "@/shared/components/icons";
import { messageErrorText } from "@/modules/official";
import {
  usePostPreview,
  type InstagramInteraction,
  type PreviewSource,
  type ReplyKind,
} from "@/modules/instagram";
import { InteractionReplies } from "@/modules/conversations/presentation/components/InteractionReplies";
import { dayLabel } from "@/modules/conversations/presentation/utils/chatDates";
import { messageText } from "@/modules/conversations/presentation/utils/messageText";
import {
  messageActionsOf,
  ourReaction,
  withOurReaction,
  type ActionContext,
} from "@/modules/conversations/presentation/utils/messageActions";
import { hasFailed } from "@/modules/conversations/presentation/utils/pendingSend";
import type { TimelineEntry } from "@/modules/conversations/presentation/utils/timeline";
import type {
  ChatMessage,
  DeleteScope,
} from "@/modules/conversations/domain/entities/Conversation";

/** The Instagram kinds drawn as a card of their post or story. */
const CARD_KINDS = new Set([
  "comment",
  "mention",
  "share",
  "story_reply",
  "story_mention",
]);

/** The failures that a resend of the same message only repeats. */
const WINDOW_REASONS = new Set<string>([
  "window_closed",
  "reply_window_closed",
]);

/** The file of a stored message. The API serves it whatever its status but
 *  `unavailable`: one not copied yet (or whose copy gave up) is read live
 *  from the channel. */
function storedSrc(message: ChatMessage): string | undefined {
  const { media } = message;
  if (!media || media.status === "unavailable") return undefined;
  return apiUrl(`/media/${encodeURIComponent(media.id)}`);
}

type Translate = (key: string, options?: Record<string, string>) => string;

/** Who answered whom, as Instagram says it above the bubble ("Você
 *  respondeu a Ana"). `quotedFromMe` is null when the quoted message is not
 *  loaded. */
function instagramQuoteLabel(
  fromMe: boolean,
  quotedFromMe: boolean | null,
  peerName: string,
  t: Translate,
): string {
  const name = { name: peerName };
  if (quotedFromMe === null) {
    return fromMe ? t("quoteInstagram.you") : t("quoteInstagram.them", name);
  }
  if (fromMe) {
    return quotedFromMe
      ? t("quoteInstagram.youToYou")
      : t("quoteInstagram.youToThem", name);
  }
  return quotedFromMe
    ? t("quoteInstagram.themToYou", name)
    : t("quoteInstagram.themToThem", name);
}

/** The line a quote shows of the message it answers. */
function quoteOf(
  entry: TimelineEntry,
  channel: DeviceType,
  peerName: string,
  t: Translate,
  tc: Translate,
  onOpen: (() => void) | undefined,
): BubbleQuoteData | undefined {
  const { quoted } = entry;
  if (quoted === undefined) return undefined;
  const label =
    channel === "INSTAGRAM"
      ? instagramQuoteLabel(
          entry.message.fromMe,
          quoted ? quoted.message.fromMe : null,
          peerName,
          t,
        )
      : undefined;
  if (quoted === null) {
    return { text: tc("chat.quoteMissing"), fromMe: false, label };
  }
  const { message } = quoted;
  const text = message.deletedAt
    ? tc("chat.deleted")
    : (messageText(message, t, channel) ?? t(`type.${message.type}`));
  return {
    author: message.senderName,
    text,
    fromMe: message.fromMe,
    onOpen,
    label,
  };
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
  quote: BubbleQuoteData | undefined;
  errorText: string | undefined;
  onRetry: (() => void) | undefined;
  toolbar: ReactNode;
}

function PlainBubble({
  entry,
  channel,
  quote,
  errorText,
  onRetry,
  toolbar,
}: BubbleProps) {
  const { message, send } = entry;
  return (
    <ChatBubble
      message={message}
      channel={channel}
      isFirst={entry.isFirst}
      showAuthor={entry.showAuthor}
      quote={quote}
      mediaSrc={send ? (send.localSrc ?? undefined) : storedSrc(message)}
      mediaStatus={send ? undefined : message.media?.status}
      errorText={errorText}
      onRetry={onRetry}
      toolbar={toolbar}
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
      quote={props.quote}
      mediaSrc={storedSrc(message)}
      mediaStatus={message.media?.status}
      previewSrc={preview.url ?? undefined}
      errorText={props.errorText}
      onRetry={props.onRetry}
      toolbar={props.toolbar}
    />
  );
}

/** What the actions of a message do, the same for every line. Must be
 *  stable. */
export interface MessageActionHandlers {
  context: ActionContext;
  onReact: (message: ChatMessage, emoji: string) => void;
  onQuote: (message: ChatMessage) => void;
  onCopy: (text: string) => void;
  /** Asks first; the focus goes back to `returnFocusTo` after. */
  onDelete: (
    message: ChatMessage,
    scope: DeleteScope,
    returnFocusTo: HTMLElement | null,
  ) => void;
  /** Answers an Instagram comment or mention, in public or in private. */
  onAnswer?: (interaction: InstagramInteraction, kind: ReplyKind) => void;
}

/** A line reached from a quote: one jump (`id`), and whether the line was
 *  drawn and focused for it. */
export interface RowHighlight {
  id: number;
  isReached: boolean;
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
  /** Sends a stored message of ours that failed again, as a new message.
   *  None without it (or once it was asked). Must be stable. */
  onResend?: (messageId: string) => void;
  /** Goes to the line a quote answers. Must be stable. */
  onOpenQuote?: (key: string) => void;
  /** It was just reached from a quote: it is tinted, and takes the focus once
   *  per jump (`id`) while the jump is not `isReached`. */
  highlight?: RowHighlight;
  /** Told once a highlighted line is drawn and focused. Must be stable. */
  onReached?: (id: number) => void;
  /** The Instagram comment or mention it shows: its answers go in the
   *  bubble's menu, its state under it. */
  interaction?: InstagramInteraction;
  /** Who the chat is with, for Instagram's "Você respondeu a Ana". */
  peerName?: string;
  /** A quiet line under the bubble ("Visto · há 2 h"). */
  footnote?: string;
  /** Beside a stored message's bubble: react, reply, copy, delete, as its
   *  channel allows. None without it. */
  messageActions?: MessageActionHandlers;
  /** Ours as just chosen (`""`: taken back), until the message says it. */
  chosenReaction?: string;
  /** A delete was asked and does not show yet. */
  isDeleting?: boolean;
}

/**
 * One line of the conversation: the day above the first of its day, then the
 * bubble, with the air of the prototype (10px between runs, 2px within one).
 * A message written here that failed offers to try again and to discard it;
 * a stored one of ours says why it failed and offers to be sent again. Its height comes from its content
 * only (the picture's place is kept before it loads), so the list measures it
 * once. A quote of a loaded message goes to it.
 */
export const MessageRow = memo(function MessageRow({
  entry,
  deviceId,
  channel,
  now,
  onRetry,
  onDiscard,
  onResend,
  onOpenQuote,
  highlight,
  onReached,
  interaction,
  peerName = "",
  footnote,
  messageActions,
  chosenReaction,
  isDeleting = false,
}: MessageRowProps) {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const { t: to } = useTranslation("official");
  const { t: ti } = useTranslation("instagram");
  const line = useRef<HTMLDivElement>(null);

  // Reached from a quote: a screen reader goes on from here. Only once per
  // jump: a line that the list draws again (it left the window and came back)
  // while still tinted does not take the focus back.
  const jumpId = highlight && !highlight.isReached ? highlight.id : null;
  const focusedJump = useRef<number | null>(null);
  useEffect(() => {
    if (jumpId === null || focusedJump.current === jumpId) return;
    focusedJump.current = jumpId;
    line.current?.focus({ preventScroll: true });
    onReached?.(jumpId);
  }, [jumpId, onReached]);
  const isHighlighted = highlight !== undefined;
  const { send } = entry;
  const stored = entry.message;
  // Ours just chosen takes the place of the one the message has: counted
  // once.
  const message =
    chosenReaction === undefined
      ? stored
      : {
          ...stored,
          reactions: withOurReaction(
            stored.reactions,
            chosenReaction,
            stored.sentAt,
          ),
        };
  const shown = message === stored ? entry : { ...entry, message };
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
    // Outside the 24 h window the same message fails again.
    const canResend =
      message.status === "FAILED" &&
      message.deletedAt === null &&
      !WINDOW_REASONS.has(message.error.reason);
    retry = onResend && canResend ? () => onResend(message.id) : undefined;
  }

  const allowed =
    send || isDeleting || !messageActions
      ? null
      : messageActionsOf(stored, messageActions.context);
  const { onAnswer } = messageActions ?? {};
  const menuItems: MessageMenuItem[] = interaction
    ? [
        ...(onAnswer
          ? [
              {
                value: "reply-public",
                label: ti("action.replyPublic"),
                icon: FiMessageCircle,
                disabled: !interaction.canReplyInPublic,
                onSelect: () => onAnswer(interaction, "PUBLIC"),
              },
              {
                value: "reply-private",
                label: ti("action.replyPrivate"),
                icon: FiInbox,
                disabled: !interaction.canReplyInPrivate,
                onSelect: () => onAnswer(interaction, "PRIVATE"),
              },
            ]
          : []),
      ]
    : [];
  const toolbar = allowed ? (
    <MessageActionBar
      reactions={allowed.reactions}
      myReaction={
        chosenReaction === undefined
          ? ourReaction(stored)
          : chosenReaction || null
      }
      onReact={(emoji) => messageActions?.onReact(stored, emoji)}
      onReply={
        allowed.canReply ? () => messageActions?.onQuote(stored) : undefined
      }
      onCopy={
        allowed.copyText === null
          ? undefined
          : () => messageActions?.onCopy(allowed.copyText as string)
      }
      deleteScopes={allowed.deleteScopes}
      onDelete={(scope, returnFocusTo) =>
        messageActions?.onDelete(stored, scope, returnFocusTo)
      }
      fromMe={stored.fromMe}
      menuItems={menuItems}
    />
  ) : null;

  const { quoted } = entry;
  const bubbleProps: BubbleProps = {
    entry: shown,
    channel,
    quote: quoteOf(
      shown,
      channel,
      peerName,
      t,
      tc,
      quoted && onOpenQuote ? () => onOpenQuote(quoted.key) : undefined,
    ),
    errorText,
    onRetry: retry,
    toolbar,
  };

  return (
    <Box
      ref={line}
      px="6"
      // Padding, not margin: the list measures the line's own box.
      pt={entry.startsDay ? undefined : entry.isFirst ? "10px" : "2px"}
      display="flex"
      flexDirection="column"
      data-cy="chat-row"
      data-highlighted={isHighlighted || undefined}
      // Focusable by script only: a quote takes the reader here.
      tabIndex={-1}
      bg={isHighlighted ? "chat.wash" : "transparent"}
      transition="background-color 600ms ease"
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "-2px",
      }}
    >
      {entry.startsDay ? (
        <ChatDaySeparator label={dayLabel(message.sentAt, t, now)} />
      ) : null}
      <Box
        display="flex"
        flexDirection="column"
        opacity={isDeleting ? 0.55 : 1}
        transition="opacity 150ms ease"
        aria-busy={isDeleting || undefined}
      >
        {isCard ? (
          <CardBubble deviceId={deviceId} {...bubbleProps} />
        ) : (
          <PlainBubble {...bubbleProps} />
        )}
      </Box>
      {isDeleting ? (
        <chakra.span
          data-cy="message-deleting"
          role="status"
          alignSelf={stored.fromMe ? "flex-end" : "flex-start"}
          mt="0.5"
          fontSize="xs"
          color="text.muted"
        >
          {tc("chat.deleting")}
        </chakra.span>
      ) : null}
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
      {footnote ? (
        <chakra.span
          data-cy="message-footnote"
          alignSelf={stored.fromMe ? "flex-end" : "flex-start"}
          mt="0.5"
          fontSize="2xs"
          color="chat.meta"
        >
          {footnote}
        </chakra.span>
      ) : null}
      {interaction ? <InteractionReplies interaction={interaction} /> : null}
    </Box>
  );
});
