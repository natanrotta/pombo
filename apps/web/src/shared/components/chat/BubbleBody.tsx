import type { ReactNode } from "react";
import { chakra, Icon } from "@chakra-ui/react";
import type { MediaStatus } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import {
  FiCornerUpLeft,
  FiHelpCircle,
  FiSlash,
} from "@/shared/components/icons";
import { BubbleAudio } from "./BubbleAudio";
import { BubbleContacts } from "./BubbleContacts";
import { BubbleDocument } from "./BubbleDocument";
import { BubbleLocation } from "./BubbleLocation";
import { BubbleMedia } from "./BubbleMedia";
import { MEDIA_KINDS, type BubbleKind, type BubbleMessage } from "./bubbleKind";
import { parseWhatsAppText, type TextNode } from "./whatsAppText";

interface BubbleBodyProps {
  kind: BubbleKind;
  message: BubbleMessage;
  mediaSrc?: string;
  /** Where the API has the file (`MessageMediaDTO.status`). */
  mediaStatus?: MediaStatus;
  /** WhatsApp's `*bold*`, `~strike~` and code apply; Instagram has none, so
   *  its `*` and `_` are only characters. */
  isFormatted?: boolean;
}

/** The marks as elements around text nodes, never as markup. */
const renderNodes = (nodes: TextNode[]): ReactNode[] =>
  nodes.map((node, index) => {
    if (typeof node === "string") return node;
    const children = renderNodes(node.children);
    // The text of a message never changes, so its order is a stable key.
    switch (node.mark) {
      case "bold":
        return (
          <chakra.strong key={index} fontWeight="700">
            {children}
          </chakra.strong>
        );
      case "italic":
        // Emphasis for a screen reader; the interface never slants text.
        return (
          <chakra.em key={index} fontStyle="normal">
            {children}
          </chakra.em>
        );
      case "strike":
        return (
          <chakra.s key={index} textDecoration="line-through">
            {children}
          </chakra.s>
        );
      case "code":
        return (
          <chakra.code
            key={index}
            textStyle="mono"
            fontSize="xs"
            px="1"
            borderRadius="xs"
            bg="bg.muted"
            whiteSpace="pre-wrap"
            wordBreak="break-word"
          >
            {children}
          </chakra.code>
        );
    }
  });

/** What goes inside the bubble, by kind: the file, the place, the cards or
 *  the text. The frame, the quote and the corner belong to `ChatBubble`. */
export function BubbleBody({
  kind,
  message,
  mediaSrc,
  mediaStatus,
  isFormatted = false,
}: BubbleBodyProps) {
  const { t } = useTranslation("common");
  const content = message.content ?? {};
  const text = content.text ? (
    <chakra.span
      whiteSpace="pre-wrap"
      px={MEDIA_KINDS.has(kind) ? "7px" : undefined}
    >
      {isFormatted
        ? renderNodes(parseWhatsAppText(content.text))
        : content.text}
    </chakra.span>
  ) : null;

  switch (kind) {
    case "deleted":
      return (
        <chakra.span
          data-cy="bubble-deleted"
          display="inline-flex"
          alignItems="center"
          gap="1.5"
          color="chat.meta"
        >
          <Icon boxSize="3.5" aria-hidden>
            <FiSlash />
          </Icon>
          {message.deletedScope === "me"
            ? t("chat.deletedForMe")
            : t("chat.deleted")}
        </chakra.span>
      );
    case "image":
    case "video":
    case "gif":
      return (
        <>
          <BubbleMedia
            kind={kind}
            media={content.media}
            src={mediaSrc}
            status={mediaStatus}
            alt={content.text}
          />
          {text}
        </>
      );
    case "audio":
    case "voice":
      return (
        <BubbleAudio
          media={content.media}
          src={mediaSrc}
          status={mediaStatus}
          isVoice={kind === "voice"}
        />
      );
    case "document":
      return (
        <>
          <BubbleDocument
            media={content.media}
            src={mediaSrc}
            status={mediaStatus}
          />
          {text}
        </>
      );
    case "location":
      return content.location ? (
        <BubbleLocation location={content.location} />
      ) : (
        text
      );
    case "contacts":
      return <BubbleContacts content={content} />;
    case "template":
    case "buttons":
    case "list":
    case "cta_url": {
      const header = content.template?.header ?? content.interactive?.header;
      const footer = content.template?.footer ?? content.interactive?.footer;
      return (
        <>
          {header ? (
            <chakra.span display="block" fontWeight="600" mb="0.5">
              {header}
            </chakra.span>
          ) : null}
          {text}
          {footer ? (
            <chakra.span display="block" mt="1" fontSize="xs" color="chat.meta">
              {footer}
            </chakra.span>
          ) : null}
        </>
      );
    }
    case "reply":
      return (
        <chakra.span display="inline-flex" flexDirection="column" gap="0.5">
          <chakra.span
            display="inline-flex"
            alignItems="center"
            gap="1"
            fontSize="2xs"
            color="chat.meta"
          >
            <Icon boxSize="3" aria-hidden>
              <FiCornerUpLeft />
            </Icon>
            {t("chat.replyChoice")}
          </chakra.span>
          <chakra.span fontWeight="500">
            {content.reply?.title ?? content.text}
          </chakra.span>
        </chakra.span>
      );
    case "unsupported":
      return (
        <chakra.span
          data-cy="bubble-unsupported"
          display="inline-flex"
          alignItems="center"
          gap="1.5"
          color="chat.meta"
        >
          <Icon boxSize="3.5" aria-hidden>
            <FiHelpCircle />
          </Icon>
          {content.unsupported?.kind
            ? t("chat.unsupportedKind", {
                kind: t(`chat.unsupportedKinds.${content.unsupported.kind}`, {
                  defaultValue: content.unsupported.kind,
                }),
              })
            : t("chat.unsupported")}
        </chakra.span>
      );
    default:
      return text;
  }
}
