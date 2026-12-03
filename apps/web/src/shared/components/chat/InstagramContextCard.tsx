import { chakra, Icon } from "@chakra-ui/react";
import type { InstagramPostRef } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import {
  InstagramTile,
  FiExternalLink,
  FiImage,
} from "@/shared/components/icons";
import { ChatAvatar } from "@/shared/components/ui/ChatAvatar";
import { safeHref, safeMediaSrc } from "./bubbleKind";

export type InstagramCardKind =
  "comment" | "mention" | "share" | "story_reply" | "story_mention";

interface InstagramContextCardProps {
  kind: InstagramCardKind;
  post?: InstagramPostRef;
  /** The post's picture, when the caller has it. */
  previewSrc?: string;
}

const STORY_KINDS = new Set<InstagramCardKind>([
  "story_reply",
  "story_mention",
]);

/** What the card is ("Comentou na sua publicação", "Compartilhou um reel"). */
function labelKey(
  kind: InstagramCardKind,
  productType: string | undefined,
): string {
  switch (kind) {
    case "comment":
      return "chat.instagram.comment";
    case "mention":
      return "chat.instagram.mention";
    case "story_reply":
      return "chat.instagram.storyReply";
    case "story_mention":
      return "chat.instagram.storyMention";
    case "share":
      if (productType === "REELS") return "chat.instagram.shareReel";
      if (productType === "STORY") return "chat.instagram.shareStory";
      return "chat.instagram.share";
  }
}

/**
 * What an Instagram message is about, drawn as Instagram's Direct draws a
 * post: a card on the side of who sent it, with a header (the author's
 * avatar and `@`, a story's ring around it, or Instagram's mark and what it
 * is), the picture, and a line that says what happened ("Comentou na sua
 * publicação") or the caption of what was shared. The header's link opens it
 * on Instagram. Every text here was written by somebody else: text only.
 */
export function InstagramContextCard({
  kind,
  post,
  previewSrc: rawPreviewSrc,
}: InstagramContextCardProps) {
  const { t } = useTranslation("common");
  const previewSrc = safeMediaSrc(rawPreviewSrc);
  const isStory = STORY_KINDS.has(kind) || post?.productType === "STORY";
  const href = safeHref(post?.permalink);
  // Who wrote the comment or the mention; Meta does not say who made what
  // was shared, nor whose story was answered (ours).
  const handle =
    kind === "comment" || kind === "mention" || kind === "story_mention"
      ? post?.username
      : undefined;
  const label = t(labelKey(kind, post?.productType));
  const caption = post?.title;

  return (
    <chakra.div
      data-cy="instagram-context-card"
      data-kind={kind}
      display="flex"
      flexDirection="column"
      w="220px"
      maxW="full"
      my="0.5"
      borderRadius="18px"
      overflow="hidden"
      bg="chat.in"
      boxShadow="0 0 0 1px {colors.chat.in-border}"
    >
      <chakra.div display="flex" alignItems="center" gap="2" px="2.5" py="2">
        <chakra.span
          aria-hidden
          flexShrink={0}
          p={isStory ? "2px" : undefined}
          borderRadius="full"
          bgGradient={isStory ? "to-tr" : undefined}
          gradientFrom="chat.story-from"
          gradientTo="chat.story-to"
        >
          {handle ? (
            <ChatAvatar name={handle} size="sm" />
          ) : (
            <chakra.span
              display="grid"
              placeItems="center"
              boxSize="28px"
              borderRadius="full"
              bg="bg.hover"
              color="text.secondary"
            >
              <Icon boxSize="3.5">
                <InstagramTile />
              </Icon>
            </chakra.span>
          )}
        </chakra.span>
        <chakra.span
          flex="1"
          minW={0}
          fontSize="xs"
          fontWeight="600"
          color="chat.text"
          truncate
        >
          {handle ? `@${handle}` : label}
        </chakra.span>
        {href ? (
          <chakra.a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={
              isStory ? t("chat.instagram.viewStory") : t("chat.instagram.open")
            }
            flexShrink={0}
            boxSize="7"
            borderRadius="md"
            display="grid"
            placeItems="center"
            color="text.muted"
            _hover={{ bg: "bg.hover", color: "text.primary" }}
            _focusVisible={{
              outline: "2px solid",
              outlineColor: "border.brand",
            }}
          >
            <Icon boxSize="3.5" aria-hidden>
              <FiExternalLink />
            </Icon>
          </chakra.a>
        ) : null}
      </chakra.div>
      <chakra.span
        aria-hidden
        display="grid"
        placeItems="center"
        w="full"
        h={isStory ? "290px" : "220px"}
        bg="bg.hover"
        color="text.muted"
        overflow="hidden"
      >
        {previewSrc ? (
          <chakra.img
            src={previewSrc}
            alt=""
            display="block"
            w="full"
            h="full"
            objectFit="cover"
          />
        ) : (
          <Icon boxSize="6" strokeWidth={1.5}>
            <FiImage />
          </Icon>
        )}
      </chakra.span>
      {handle || caption ? (
        <chakra.span
          display="flex"
          flexDirection="column"
          gap="0.5"
          px="2.5"
          py="2"
          lineHeight="1.35"
        >
          {handle ? (
            <chakra.span fontSize="2xs" color="chat.meta">
              {label}
            </chakra.span>
          ) : null}
          {caption ? (
            <chakra.span fontSize="xs" color="chat.text" lineClamp={2}>
              {caption}
            </chakra.span>
          ) : null}
        </chakra.span>
      ) : null}
    </chakra.div>
  );
}
