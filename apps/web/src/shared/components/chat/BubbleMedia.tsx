import { useState } from "react";
import { chakra, Icon } from "@chakra-ui/react";
import type { StoredMedia } from "@pingo/shared-types";
import { useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { FiFilm, FiImage, FiPlay } from "@/shared/components/icons";
import { formatDuration, safeMediaSrc } from "./bubbleKind";

interface BubbleMediaProps {
  kind: "image" | "video" | "gif";
  media?: StoredMedia;
  /** The file, when the caller has it (`GET /media/:id`). Without it the
   *  bubble keeps the picture's place with a quiet tile. */
  src?: string;
  /** The caption, or a name for the picture. */
  alt?: string;
}

const TILE_H = "150px";

/**
 * The picture of a photo, a video or a GIF (`.bmed`), edge to edge inside a
 * thin frame. A video plays on demand, with the browser's controls. A GIF is
 * a video or an image that loops without sound: it plays by itself, except
 * when the reader asked for less motion, and it carries a "GIF" mark. With
 * less motion, a GIF that is an image (Instagram's) waits behind a still tile
 * and a "play GIF" button, since an `<img>` cannot be paused.
 */
export function BubbleMedia({
  kind,
  media,
  src: rawSrc,
  alt,
}: BubbleMediaProps) {
  const { t } = useTranslation("common");
  const isReduced = useReducedMotion() ?? false;
  const [isGifRevealed, setIsGifRevealed] = useState(false);
  const src = safeMediaSrc(rawSrc);
  const duration = formatDuration(media?.seconds);
  const label =
    alt ||
    t(
      kind === "image"
        ? "chat.image"
        : kind === "gif"
          ? "chat.gif"
          : "chat.video",
    );
  const isVideoFile =
    kind === "video" ||
    (kind === "gif" && !media?.mimeType?.startsWith("image/"));

  const frame = {
    position: "relative",
    display: "block",
    w: "full",
    h: TILE_H,
    mb: "5px",
    borderRadius: "lg",
    overflow: "hidden",
    bg: "chat.media",
  } as const;

  if (!src) {
    return (
      <chakra.span
        {...frame}
        data-cy="bubble-media"
        data-kind={kind}
        role="img"
        aria-label={label}
        display="flex"
        alignItems="center"
        justifyContent="center"
        color="chat.meta"
      >
        <Icon boxSize="26px" strokeWidth={1.4} aria-hidden>
          {kind === "image" ? <FiImage /> : <FiFilm />}
        </Icon>
        {kind === "video" ? (
          <chakra.span
            position="absolute"
            inset="0"
            m="auto"
            boxSize="10"
            borderRadius="full"
            bg="chat.overlay"
            color="chat.on-overlay"
            display="flex"
            alignItems="center"
            justifyContent="center"
            ps="2px"
            aria-hidden
          >
            <Icon boxSize="3.5" fill="currentColor" strokeWidth={0}>
              <FiPlay />
            </Icon>
          </chakra.span>
        ) : null}
        {kind === "video" && duration ? (
          <DurationChip>{duration}</DurationChip>
        ) : null}
        {kind === "gif" ? <GifMark /> : null}
      </chakra.span>
    );
  }

  if (!isVideoFile && kind === "gif" && isReduced && !isGifRevealed) {
    return (
      <chakra.span
        {...frame}
        data-cy="bubble-media"
        data-kind={kind}
        display="flex"
        alignItems="center"
        justifyContent="center"
        color="chat.meta"
      >
        <Icon boxSize="26px" strokeWidth={1.4} aria-hidden>
          <FiFilm />
        </Icon>
        <chakra.button
          type="button"
          data-cy="gif-play"
          onClick={() => setIsGifRevealed(true)}
          aria-label={t("chat.playGif", { name: label })}
          position="absolute"
          inset="0"
          m="auto"
          boxSize="10"
          borderRadius="full"
          bg="chat.overlay"
          color="chat.on-overlay"
          display="flex"
          alignItems="center"
          justifyContent="center"
          ps="2px"
          cursor="pointer"
          _focusVisible={{
            outline: "2px solid",
            outlineColor: "border.brand",
            outlineOffset: "2px",
          }}
        >
          <Icon boxSize="3.5" fill="currentColor" strokeWidth={0} aria-hidden>
            <FiPlay />
          </Icon>
        </chakra.button>
        <GifMark />
      </chakra.span>
    );
  }

  if (!isVideoFile) {
    return (
      <chakra.span {...frame} data-cy="bubble-media" data-kind={kind}>
        <chakra.img
          src={src}
          alt={label}
          w="full"
          h="full"
          objectFit="cover"
          loading="lazy"
        />
        {kind === "gif" ? <GifMark /> : null}
      </chakra.span>
    );
  }

  if (kind === "gif") {
    return (
      <chakra.span {...frame} data-cy="bubble-media" data-kind={kind}>
        <chakra.video
          src={src}
          aria-label={label}
          autoPlay={!isReduced}
          loop
          muted
          playsInline
          controls={isReduced}
          w="full"
          h="full"
          objectFit="cover"
        />
        <GifMark />
      </chakra.span>
    );
  }

  return (
    <chakra.span {...frame} data-cy="bubble-media" data-kind={kind} bg="bg.ink">
      <chakra.video
        src={src}
        aria-label={label}
        controls
        preload="metadata"
        playsInline
        w="full"
        h="full"
        objectFit="contain"
      />
    </chakra.span>
  );
}

function DurationChip({ children }: { children: string }) {
  return (
    <chakra.span
      position="absolute"
      insetStart="2"
      bottom="7px"
      px="1.5"
      py="1px"
      borderRadius="sm"
      bg="chat.overlay"
      color="chat.on-overlay"
      fontSize="2xs"
      fontVariantNumeric="tabular-nums"
    >
      {children}
    </chakra.span>
  );
}

/** The "GIF" mark in the corner of a looping picture. */
function GifMark() {
  const { t } = useTranslation("common");
  return (
    <chakra.span
      data-cy="gif-mark"
      position="absolute"
      insetStart="2"
      top="2"
      px="1.5"
      borderRadius="sm"
      bg="chat.overlay"
      color="chat.on-overlay"
      fontSize="2xs"
      fontWeight="700"
      letterSpacing="0.04em"
      lineHeight="18px"
    >
      {t("chat.gif")}
    </chakra.span>
  );
}
