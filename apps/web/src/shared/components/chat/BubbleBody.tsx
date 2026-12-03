import { chakra, Icon } from "@chakra-ui/react";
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

interface BubbleBodyProps {
  kind: BubbleKind;
  message: BubbleMessage;
  mediaSrc?: string;
}

/** What goes inside the bubble, by kind: the file, the place, the cards or
 *  the text. The frame, the quote and the corner belong to `ChatBubble`. */
export function BubbleBody({ kind, message, mediaSrc }: BubbleBodyProps) {
  const { t } = useTranslation("common");
  const content = message.content ?? {};
  const text = content.text ? (
    <chakra.span
      whiteSpace="pre-wrap"
      px={MEDIA_KINDS.has(kind) ? "7px" : undefined}
    >
      {content.text}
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
          isVoice={kind === "voice"}
        />
      );
    case "document":
      return (
        <>
          <BubbleDocument media={content.media} src={mediaSrc} />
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
          display="inline-flex"
          alignItems="center"
          gap="1.5"
          color="chat.meta"
        >
          <Icon boxSize="3.5" aria-hidden>
            <FiHelpCircle />
          </Icon>
          {content.unsupported?.kind
            ? t("chat.unsupportedKind", { kind: content.unsupported.kind })
            : t("chat.unsupported")}
        </chakra.span>
      );
    default:
      return text;
  }
}
