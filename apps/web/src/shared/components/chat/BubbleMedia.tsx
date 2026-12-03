import { useState, type ReactNode } from "react";
import { chakra, Icon, useDisclosure } from "@chakra-ui/react";
import type { MediaStatus, StoredMedia } from "@pingo/shared-types";
import { useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { FiFilm, FiImage, FiPlay } from "@/shared/components/icons";
import { BubbleMediaState, MediaStateAnnouncer } from "./BubbleMediaState";
import { MediaViewer } from "./MediaViewer";
import { formatDuration, mediaAspectRatio, safeMediaSrc } from "./bubbleKind";
import { useMediaLoad } from "./useMediaLoad";

interface BubbleMediaProps {
  kind: "image" | "video" | "gif";
  media?: StoredMedia;
  /** The file, when the caller has it (`GET /media/:id`). Without it the
   *  bubble keeps the picture's place with a quiet tile. */
  src?: string;
  /** Where the API has the file (`MessageMediaDTO.status`). */
  status?: MediaStatus;
  /** The caption, or a name for the picture. */
  alt?: string;
}

const FOCUS_RING = {
  outline: "2px solid",
  outlineColor: "border.brand",
  outlineOffset: "2px",
} as const;

/**
 * The picture of a photo, a video or a GIF (`.bmed`), edge to edge inside a
 * thin frame. Its box takes the shape the channel told (or the prototype's
 * tile) before the file loads, so the conversation never jumps.
 *
 * A click (or Enter) opens it at full size (`MediaViewer`): a photo or a GIF
 * to look at, a video to play. A GIF is a video or an image that loops
 * without sound: it plays by itself, except when the reader asked for less
 * motion, when it waits behind a still and a "play GIF" button.
 *
 * Without the file it says why: Pingo is still getting it, it did not load
 * (try again), or the channel no longer has it.
 */
export function BubbleMedia({
  kind,
  media,
  src: rawSrc,
  status,
  alt,
}: BubbleMediaProps) {
  const { t } = useTranslation("common");
  const isReduced = useReducedMotion() ?? false;
  const [isGifRevealed, setIsGifRevealed] = useState(false);
  const viewer = useDisclosure();
  const src = status === "unavailable" ? undefined : safeMediaSrc(rawSrc);
  const load = useMediaLoad(src, status);
  const duration = formatDuration(media?.seconds);
  const typeLabel = t(
    kind === "image"
      ? "chat.image"
      : kind === "gif"
        ? "chat.gif"
        : "chat.video",
  );
  const label = alt || typeLabel;
  const isVideoFile =
    kind === "video" ||
    (kind === "gif" && !media?.mimeType?.startsWith("image/"));

  // Kept at one place of the tree whatever the box shows, so an open viewer
  // stays open (and gives the focus back) when the thumbnail changes state.
  const around = (
    <>
      <MediaStateAnnouncer state={load.state} />
      {src ? (
        <MediaViewer
          isOpen={viewer.open}
          onClose={viewer.onClose}
          kind={kind}
          src={src}
          isVideo={isVideoFile}
          title={typeLabel}
          caption={alt}
          fileName={media?.fileName}
        />
      ) : null}
    </>
  );

  const wrap = (box: ReactNode) => (
    <>
      {box}
      {around}
    </>
  );

  const frame = {
    position: "relative",
    display: "block",
    w: "full",
    aspectRatio: mediaAspectRatio(media),
    mb: "5px",
    borderRadius: "lg",
    overflow: "hidden",
    bg: "chat.media",
  } as const;

  if (load.state !== "ready") {
    return wrap(
      <chakra.span
        {...frame}
        data-cy="bubble-media"
        data-kind={kind}
        role="group"
        aria-label={label}
      >
        <BubbleMediaState state={load.state} onRetry={load.retry} />
      </chakra.span>,
    );
  }

  if (!src) {
    return wrap(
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
        {kind === "video" ? <PlayDisc /> : null}
        {kind === "video" && duration ? (
          <DurationChip>{duration}</DurationChip>
        ) : null}
        {kind === "gif" ? <GifMark /> : null}
      </chakra.span>,
    );
  }

  if (kind === "gif" && isReduced && !isGifRevealed) {
    return wrap(
      <chakra.span
        {...frame}
        data-cy="bubble-media"
        data-kind={kind}
        display="flex"
        alignItems="center"
        justifyContent="center"
        color="chat.meta"
      >
        {isVideoFile ? (
          // A still: the first frame, never played.
          <chakra.video
            src={src}
            aria-hidden
            tabIndex={-1}
            preload="metadata"
            muted
            playsInline
            onError={load.onError}
            position="absolute"
            inset="0"
            w="full"
            h="full"
            objectFit="cover"
          />
        ) : (
          <Icon boxSize="26px" strokeWidth={1.4} aria-hidden>
            <FiFilm />
          </Icon>
        )}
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
          _focusVisible={FOCUS_RING}
        >
          <Icon boxSize="3.5" fill="currentColor" strokeWidth={0} aria-hidden>
            <FiPlay />
          </Icon>
        </chakra.button>
        <GifMark />
      </chakra.span>,
    );
  }

  const openLabel =
    kind === "video"
      ? t("chat.viewer.playVideo")
      : t(kind === "gif" ? "chat.viewer.openGif" : "chat.viewer.openImage");

  return wrap(
    <chakra.span {...frame} data-cy="bubble-media" data-kind={kind}>
      <chakra.button
        type="button"
        data-cy="bubble-media-open"
        onClick={viewer.onOpen}
        aria-label={
          alt
            ? t("chat.viewer.named", { action: openLabel, name: alt })
            : openLabel
        }
        aria-haspopup="dialog"
        position="absolute"
        inset="0"
        display="block"
        w="full"
        h="full"
        p="0"
        borderRadius="lg"
        overflow="hidden"
        cursor={kind === "video" ? "pointer" : "zoom-in"}
        _focusVisible={{ ...FOCUS_RING, outlineOffset: "-2px" }}
      >
        {!isVideoFile ? (
          <chakra.img
            src={src}
            alt={label}
            onError={load.onError}
            loading="lazy"
            w="full"
            h="full"
            objectFit="cover"
          />
        ) : kind === "gif" ? (
          <chakra.video
            src={src}
            aria-label={label}
            onError={load.onError}
            autoPlay
            loop
            muted
            playsInline
            w="full"
            h="full"
            objectFit="cover"
          />
        ) : (
          // The first frame as the poster; it plays in the viewer.
          <chakra.video
            src={src}
            aria-label={label}
            onError={load.onError}
            preload="metadata"
            muted
            playsInline
            w="full"
            h="full"
            objectFit="cover"
            bg="bg.ink"
          />
        )}
        {kind === "video" ? <PlayDisc /> : null}
        {kind === "video" && duration ? (
          <DurationChip>{duration}</DurationChip>
        ) : null}
        {kind === "gif" ? <GifMark /> : null}
      </chakra.button>
    </chakra.span>,
  );
}

/** The round play mark over a video (`.bplay`). */
function PlayDisc() {
  return (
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
      aria-hidden
    >
      {t("chat.gif")}
    </chakra.span>
  );
}
