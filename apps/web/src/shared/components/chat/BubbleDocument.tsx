import { chakra, Icon } from "@chakra-ui/react";
import type { MediaStatus, StoredMedia } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import { FiDownload } from "@/shared/components/icons";
import { formatBytes, safeMediaSrc } from "./bubbleKind";

interface BubbleDocumentProps {
  media?: StoredMedia;
  /** The file, when the caller has it: the chip becomes a download. */
  src?: string;
  /** Where the API has the file (`MessageMediaDTO.status`). */
  status?: MediaStatus;
}

/** The short name of a file's kind, from its name or its MIME type. */
function extensionOf(media: StoredMedia | undefined): string {
  const fromName = media?.fileName?.split(".").pop();
  if (fromName && fromName !== media?.fileName && fromName.length <= 4)
    return fromName.toUpperCase();
  const fromMime = media?.mimeType?.split("/").pop()?.split(/[.+-]/).pop();
  return fromMime && fromMime.length <= 4 ? fromMime.toUpperCase() : "DOC";
}

/**
 * A document (`.bdoc`): a tinted chip with the file's kind on a small page,
 * its name, its size and, with the file at hand, a download (in a new tab:
 * the API may answer with a link of the storage). One the channel no longer
 * has says so instead of its size.
 */
export function BubbleDocument({
  media,
  src: rawSrc,
  status,
}: BubbleDocumentProps) {
  const { t, i18n } = useTranslation("common");
  const isUnavailable = status === "unavailable";
  const src = isUnavailable ? undefined : safeMediaSrc(rawSrc);
  const extension = extensionOf(media);
  const name = media?.fileName || t("chat.document");
  const details = [
    extension,
    isUnavailable
      ? t("chat.mediaState.unavailable")
      : formatBytes(media?.sizeBytes, i18n.language),
  ]
    .filter(Boolean)
    .join(" · ");
  const isPdf = extension === "PDF";

  return (
    <chakra.span
      data-cy="bubble-document"
      display="flex"
      alignItems="center"
      gap="2.5"
      px="2.5"
      py="2"
      mb="1"
      borderRadius="9px"
      bg="chat.wash"
      minW="220px"
      maxW="full"
    >
      <chakra.span
        aria-hidden
        flexShrink={0}
        w="8"
        h="38px"
        borderRadius="5px"
        display="flex"
        alignItems="flex-end"
        justifyContent="center"
        pb="5px"
        fontSize="2xs"
        fontWeight="700"
        letterSpacing="0.02em"
        bg={isPdf ? "status.error.solid" : "chat.tick"}
        color={isPdf ? "chat.on-overlay" : "chat.on-tick"}
      >
        {extension}
      </chakra.span>
      <chakra.span
        flex="1"
        minW={0}
        display="flex"
        flexDirection="column"
        lineHeight="1.35"
      >
        <chakra.span fontSize="sm" fontWeight="500" truncate title={name}>
          {name}
        </chakra.span>
        <chakra.span
          fontSize="xs"
          color="chat.meta"
          fontVariantNumeric="tabular-nums"
        >
          {details}
        </chakra.span>
      </chakra.span>
      {src ? (
        <chakra.a
          href={src}
          download={media?.fileName ?? ""}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("chat.download", { name })}
          flexShrink={0}
          boxSize="7"
          borderRadius="md"
          display="grid"
          placeItems="center"
          color="chat.meta"
          _hover={{ bg: "chat.wash", color: "chat.text" }}
          _focusVisible={{ outline: "2px solid", outlineColor: "border.brand" }}
        >
          <Icon boxSize="3.5" aria-hidden>
            <FiDownload />
          </Icon>
        </chakra.a>
      ) : null}
    </chakra.span>
  );
}
