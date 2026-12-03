import { useState, type ReactNode } from "react";
import { chakra, Icon, useDisclosure } from "@chakra-ui/react";
import type { MediaStatus, StoredMedia } from "@pingo/shared-types";
import { useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { FiPlay, LuSticker } from "@/shared/components/icons";
import { BubbleMediaState, MediaStateAnnouncer } from "./BubbleMediaState";
import { MediaViewer } from "./MediaViewer";
import { safeMediaSrc } from "./bubbleKind";
import { useMediaLoad } from "./useMediaLoad";

interface BubbleStickerProps {
  media?: StoredMedia;
  /** The file, when the caller has it. */
  src?: string;
  /** Where the API has the file (`MessageMediaDTO.status`). */
  status?: MediaStatus;
}

/** A sticker is square: its box is the same before and after it loads. */
const BOX = "128px";

const FOCUS_RING = {
  outline: "2px solid",
  outlineColor: "border.brand",
  outlineOffset: "2px",
} as const;

/**
 * A sticker, drawn without a bubble in a fixed square. A click (or Enter)
 * opens it larger. One that moves waits behind a still tile when the reader
 * asked for less motion, since an `<img>` cannot be paused.
 */
export function BubbleSticker({
  media,
  src: rawSrc,
  status,
}: BubbleStickerProps) {
  const { t } = useTranslation("common");
  const isReduced = useReducedMotion() ?? false;
  const [isRevealed, setIsRevealed] = useState(false);
  const viewer = useDisclosure();
  const src = status === "unavailable" ? undefined : safeMediaSrc(rawSrc);
  const load = useMediaLoad(src, status);
  const label = t("chat.sticker");

  // At one place of the tree whatever the square shows, so an open viewer
  // stays open when the sticker changes state.
  const wrap = (box: ReactNode) => (
    <>
      {box}
      <MediaStateAnnouncer state={load.state} />
      {src ? (
        <MediaViewer
          isOpen={viewer.open}
          onClose={viewer.onClose}
          kind="sticker"
          src={src}
          isVideo={false}
          title={label}
        />
      ) : null}
    </>
  );

  const tile = {
    position: "relative",
    boxSize: BOX,
    borderRadius: "2xl",
    bg: "chat.media",
    color: "chat.meta",
    display: "grid",
    placeItems: "center",
  } as const;

  if (load.state !== "ready") {
    return wrap(
      <chakra.span
        {...tile}
        data-cy="bubble-sticker"
        role="group"
        aria-label={label}
      >
        <BubbleMediaState
          state={load.state}
          onRetry={load.retry}
          variant="compact"
        />
      </chakra.span>,
    );
  }

  if (!src || (media?.animated && isReduced && !isRevealed)) {
    return wrap(
      <chakra.span
        {...tile}
        data-cy="bubble-sticker"
        role={src ? undefined : "img"}
        aria-label={src ? undefined : label}
      >
        <Icon boxSize="8" strokeWidth={1.4} aria-hidden>
          <LuSticker />
        </Icon>
        {src ? (
          <chakra.button
            type="button"
            data-cy="sticker-play"
            onClick={() => setIsRevealed(true)}
            aria-label={t("chat.playSticker")}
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
            _focusVisible={FOCUS_RING}
          >
            <Icon boxSize="3.5" fill="currentColor" strokeWidth={0} aria-hidden>
              <FiPlay />
            </Icon>
          </chakra.button>
        ) : null}
      </chakra.span>,
    );
  }

  return wrap(
    <chakra.button
      type="button"
      data-cy="bubble-sticker"
      onClick={viewer.onOpen}
      aria-label={t("chat.viewer.openSticker")}
      aria-haspopup="dialog"
      display="block"
      boxSize={BOX}
      p="0"
      borderRadius="2xl"
      cursor="zoom-in"
      _focusVisible={FOCUS_RING}
    >
      <chakra.img
        src={src}
        alt={label}
        onError={load.onError}
        loading="lazy"
        boxSize="full"
        objectFit="contain"
      />
    </chakra.button>,
  );
}
