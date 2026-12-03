import { chakra, Icon } from "@chakra-ui/react";
import type { InstagramPostRef } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import {
  InstagramTile,
  FiExternalLink,
  FiImage,
} from "@/shared/components/icons";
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

/** The label above the card's title. */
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
 * What an Instagram message is about: the post a comment or a mention is on,
 * the story a reply or a mention came from, or what the person shared. A
 * small card centered on the wall, above the message: a thumbnail (a story
 * gets Instagram's ring, without its yellow), a label, the caption and a link
 * that opens it on Instagram.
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
  const title =
    kind === "story_mention" && post?.username
      ? t("chat.instagram.storyMentionBody", { who: `@${post.username}` })
      : post?.title ||
        (post?.username
          ? `@${post.username}`
          : t("chat.instagram.untitledPost"));

  return (
    <chakra.div
      data-cy="instagram-context-card"
      data-kind={kind}
      alignSelf="center"
      display="flex"
      alignItems="center"
      gap="2.5"
      p="1.5"
      my="2.5"
      maxW="min(420px, 100%)"
      borderRadius="xl"
      bg="chat.in"
      boxShadow="0 0 0 1px {colors.chat.in-border}"
    >
      {isStory ? (
        <chakra.span
          aria-hidden
          flexShrink={0}
          p="1.5px"
          borderRadius="9px"
          bgGradient="to-tr"
          gradientFrom="chat.story-from"
          gradientTo="chat.story-to"
        >
          <chakra.span
            display="block"
            w="26px"
            h="9"
            borderRadius="7.5px"
            borderWidth="1.5px"
            borderColor="chat.in"
            bg="bg.hover"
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
            ) : null}
          </chakra.span>
        </chakra.span>
      ) : (
        <chakra.span
          aria-hidden
          flexShrink={0}
          boxSize="9"
          borderRadius="md"
          bg="bg.hover"
          display="grid"
          placeItems="center"
          color="text.muted"
          overflow="hidden"
        >
          {previewSrc ? (
            <chakra.img
              src={previewSrc}
              alt=""
              w="full"
              h="full"
              objectFit="cover"
            />
          ) : (
            <Icon boxSize="4" strokeWidth={1.7}>
              <FiImage />
            </Icon>
          )}
        </chakra.span>
      )}
      <chakra.span
        display="flex"
        flexDirection="column"
        lineHeight="1.35"
        minW={0}
      >
        <chakra.span
          display="flex"
          alignItems="center"
          gap="5px"
          fontSize="2xs"
          color="chat.meta"
        >
          <Icon boxSize="3" aria-hidden>
            <InstagramTile />
          </Icon>
          {t(labelKey(kind, post?.productType))}
        </chakra.span>
        <chakra.span fontSize="xs" fontWeight="500" color="chat.text" truncate>
          {title}
        </chakra.span>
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
          ms="1"
          borderRadius="md"
          display="grid"
          placeItems="center"
          color="text.muted"
          _hover={{ bg: "bg.hover", color: "text.primary" }}
          _focusVisible={{ outline: "2px solid", outlineColor: "border.brand" }}
        >
          <Icon boxSize="3.5" aria-hidden>
            <FiExternalLink />
          </Icon>
        </chakra.a>
      ) : null}
    </chakra.div>
  );
}
