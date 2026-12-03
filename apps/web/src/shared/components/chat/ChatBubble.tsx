import type { ReactNode } from "react";
import { chakra, Icon } from "@chakra-ui/react";
import type {
  DeviceType,
  MediaStatus,
  StoredInteractive,
} from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import { FiFileText, FiHeart } from "@/shared/components/icons";
import { formatTime } from "@/shared/utils/date";
import { BubbleActions, type BubbleAction } from "./BubbleActions";
import { BubbleBody } from "./BubbleBody";
import { BubbleFailure } from "./BubbleFailure";
import { BubbleMeta } from "./BubbleMeta";
import { BubbleQuote, type BubbleQuoteData } from "./BubbleQuote";
import { BubbleReactions } from "./BubbleReactions";
import { BubbleSticker } from "./BubbleSticker";
import {
  InstagramContextCard,
  type InstagramCardKind,
} from "./InstagramContextCard";
import {
  FRAMELESS_KINDS,
  MEDIA_KINDS,
  authorToneOf,
  resolveBubbleKind,
  safeMediaSrc,
  tickOf,
  type BubbleKind,
  type BubbleMessage,
} from "./bubbleKind";

interface ChatBubbleProps {
  message: BubbleMessage;
  /** The type of the chat's device (`ChatDTO.type`). Instagram's heart is a
   *  text that is only "❤️": on WhatsApp the same text stays a text. */
  channel?: DeviceType;
  /** The first of a run from the same side: its top corner is pointed. */
  isFirst?: boolean;
  /** In a group, the author's name above their first bubble. */
  showAuthor?: boolean;
  /** The message this one answers, already found by the caller. */
  quote?: BubbleQuoteData;
  /** The file of the message, when the caller has it. */
  mediaSrc?: string;
  /** Where the API has that file (`ChatMessageDTO.media.status`): still
   *  being copied, gone from the channel... Without it the file is taken as
   *  there (a send's own file, a preview). */
  mediaStatus?: MediaStatus;
  /** The picture of the Instagram post or story it is about. */
  previewSrc?: string;
  /** Why it failed, worded by the caller from `message.error.reason`. */
  errorText?: string;
  /** Offered under a failed message we sent. */
  onRetry?: () => void;
  /** Beside the bubble: what can be done with it (`MessageActionBar`), shown
   *  while the pointer or the focus is on the bubble. */
  toolbar?: ReactNode;
}

const CARD_KINDS = new Set<BubbleKind>([
  "comment",
  "mention",
  "share",
  "story_reply",
  "story_mention",
]);

/**
 * A message on the conversation's wall, of any kind: theirs white on the
 * left, ours green on the right (`.bub`), with the corner of the first of a
 * run pointed. It reads a `ChatMessageDTO`; the caller only adds what the
 * message cannot say by itself (its file, its quote, the wording of an error).
 *
 * A sticker and a heart are drawn without a bubble; an Instagram comment, a
 * mention, a share and a story get their card on the sender's side, above
 * the text; on Instagram a quote goes above the bubble; a
 * deleted message keeps its place with a quiet, upright note.
 */
export function ChatBubble({
  message,
  channel,
  isFirst = false,
  showAuthor = false,
  quote,
  mediaSrc: rawMediaSrc,
  mediaStatus,
  previewSrc: rawPreviewSrc,
  errorText,
  onRetry,
  toolbar,
}: ChatBubbleProps) {
  const { t } = useTranslation("common");
  const kind = resolveBubbleKind(message, channel);
  // Only an app path, an http(s) URL or a blob reaches a `src` or an `href`.
  const mediaSrc = safeMediaSrc(rawMediaSrc);
  const previewSrc = safeMediaSrc(rawPreviewSrc);
  const content = message.content ?? {};
  const { fromMe } = message;
  const time = formatTime(message.sentAt);
  const tick = tickOf(message.status, fromMe);
  const isFailed = tick === "failed" || (fromMe && Boolean(message.error));
  const reactions = kind === "deleted" ? [] : message.reactions;

  if (kind === "system") {
    return (
      <chakra.div
        data-cy="chat-bubble"
        data-kind={kind}
        alignSelf="center"
        my="2"
        px="2.5"
        py="1"
        borderRadius="md"
        bg="chat.in"
        boxShadow="0 0 0 1px {colors.chat.in-border}"
        fontSize="xs"
        color="chat.meta"
        textAlign="center"
        maxW="min(480px, 90%)"
      >
        {content.text}
      </chakra.div>
    );
  }

  const meta = (detached: boolean) => (
    <BubbleMeta
      time={time}
      tick={tick}
      isEdited={Boolean(message.editedAt) && kind !== "deleted"}
      isDetached={detached}
    />
  );

  const failure = isFailed ? (
    <BubbleFailure errorText={errorText} onRetry={onRetry} />
  ) : null;

  const row = (body: ReactNode) => {
    const column = (
      <>
        {body}
        {failure}
      </>
    );
    const side = {
      "data-cy": "chat-bubble",
      "data-kind": kind,
      "data-from-me": fromMe || undefined,
      position: "relative",
      display: "flex",
      alignSelf: fromMe ? "flex-end" : "flex-start",
      maxW: "min(600px, 70%)",
      mb: reactions.length > 0 ? "3" : undefined,
    } as const;
    if (!toolbar) {
      return (
        <chakra.div
          {...side}
          flexDirection="column"
          alignItems={fromMe ? "flex-end" : "flex-start"}
        >
          {column}
        </chakra.div>
      );
    }
    // The bar sits on the inner side of the bubble (`.brow`), and the
    // bubble's line is the group that reveals it.
    return (
      <chakra.div
        {...side}
        className="group"
        flexDirection={fromMe ? "row-reverse" : "row"}
        alignItems="center"
        gap="1.5"
      >
        <chakra.div
          display="flex"
          flexDirection="column"
          alignItems={fromMe ? "flex-end" : "flex-start"}
          minW={0}
          maxW="full"
        >
          {column}
        </chakra.div>
        {toolbar}
      </chakra.div>
    );
  };

  if (FRAMELESS_KINDS.has(kind)) {
    const isHeart = kind === "heart";
    return row(
      <chakra.span
        position="relative"
        display="flex"
        flexDirection="column"
        alignItems={fromMe ? "flex-end" : "flex-start"}
      >
        {isHeart ? (
          <chakra.span
            role="img"
            aria-label={t("chat.heart")}
            display="inline-flex"
          >
            <Icon
              boxSize="12"
              color="chat.heart"
              fill="currentColor"
              strokeWidth={0}
            >
              <FiHeart />
            </Icon>
          </chakra.span>
        ) : (
          <BubbleSticker
            media={content.media}
            src={mediaSrc}
            status={mediaStatus}
          />
        )}
        <chakra.span
          px="1.5"
          py="0.5"
          mt="1"
          borderRadius="md"
          bg="chat.in"
          boxShadow="0 0 0 1px {colors.chat.in-border}"
        >
          {meta(true)}
        </chakra.span>
        <BubbleReactions reactions={reactions} fromMe={fromMe} />
      </chakra.span>,
    );
  }

  // Instagram quotes above the bubble ("Você respondeu a Ana"), WhatsApp in it.
  const hasQuote = quote !== undefined && kind !== "deleted";
  const isQuoteAbove = hasQuote && channel === "INSTAGRAM";
  const quoteAbove = isQuoteAbove ? (
    <BubbleQuote {...quote} variant="instagram" />
  ) : null;
  const isMedia = MEDIA_KINDS.has(kind);
  const actions = actionsOf(kind, content);
  const badge = badgeOf(kind);
  const authorName = !fromMe && showAuthor ? message.senderName : null;

  const bubble = (
    <chakra.div
      position="relative"
      maxW="full"
      minW={0}
      px={isMedia ? "1" : "11px"}
      pt={isMedia ? "1" : "7px"}
      pb="7px"
      borderRadius="14px"
      {...(isFirst
        ? fromMe
          ? { borderTopEndRadius: "5px" }
          : { borderTopStartRadius: "5px" }
        : null)}
      bg={fromMe ? "chat.out" : "chat.in"}
      boxShadow={
        fromMe
          ? "0 0 0 1px {colors.chat.out-border}"
          : "0 0 0 1px {colors.chat.in-border}"
      }
      color="chat.text"
      textStyle="bubble"
      overflowWrap="anywhere"
      w={isMedia ? "240px" : undefined}
    >
      {badge ? (
        <chakra.span
          display="flex"
          alignItems="center"
          gap="5px"
          mb="0.5"
          fontSize="2xs"
          fontWeight="500"
          color="chat.meta"
        >
          <Icon boxSize="11px" strokeWidth={2.2} aria-hidden>
            <badge.icon />
          </Icon>
          {t(badge.label)}
        </chakra.span>
      ) : null}
      {authorName ? (
        <chakra.span
          display="block"
          fontSize="xs"
          fontWeight="600"
          color={authorToneOf(authorName)}
        >
          {authorName}
        </chakra.span>
      ) : null}
      {hasQuote && !isQuoteAbove ? <BubbleQuote {...quote} /> : null}
      <BubbleBody
        kind={kind}
        message={message}
        mediaSrc={mediaSrc}
        mediaStatus={mediaStatus}
        isFormatted={channel !== undefined && channel !== "INSTAGRAM"}
      />
      {meta(false)}
      <BubbleReactions reactions={reactions} fromMe={fromMe} />
    </chakra.div>
  );

  const withActions = actions ? (
    <chakra.span
      display="flex"
      flexDirection="column"
      alignItems="stretch"
      maxW="full"
    >
      {bubble}
      <BubbleActions {...actions} />
    </chakra.span>
  ) : (
    bubble
  );

  // A post, a reel or a story is a card on the sender's side, the text under
  // it, and the actions beside both.
  if (CARD_KINDS.has(kind)) {
    return row(
      <>
        <InstagramContextCard
          kind={kind as InstagramCardKind}
          post={content.instagram?.post}
          previewSrc={previewSrc}
        />
        {quoteAbove}
        {content.text ? withActions : null}
      </>,
    );
  }

  return row(
    <>
      {quoteAbove}
      {withActions}
    </>,
  );
}

/** The small line above a bubble that says what it is. */
function badgeOf(
  kind: BubbleKind,
): { icon: typeof FiFileText; label: string } | null {
  if (kind === "template") return { icon: FiFileText, label: "chat.template" };
  return null;
}

/** The buttons offered under the bubble, from the template or the interactive. */
function actionsOf(
  kind: BubbleKind,
  content: NonNullable<BubbleMessage["content"]>,
): {
  actions: BubbleAction[];
  list?: StoredInteractive["list"];
} | null {
  if (kind === "template" && content.template?.buttons?.length) {
    return { actions: content.template.buttons.map((title) => ({ title })) };
  }
  if (kind === "list" && content.interactive?.list) {
    return { actions: [], list: content.interactive.list };
  }
  if (
    (kind === "buttons" || kind === "cta_url") &&
    content.interactive?.buttons?.length
  ) {
    return {
      actions: content.interactive.buttons.map(({ title, url }) => ({
        title,
        url,
      })),
    };
  }
  return null;
}
