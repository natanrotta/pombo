import { useEffect, useRef, useState } from "react";
import { chakra, Icon } from "@chakra-ui/react";
import type { StoredMedia } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import {
  FiHeadphones,
  FiMic,
  FiPause,
  FiPlay,
} from "@/shared/components/icons";
import { formatDuration, safeMediaSrc } from "./bubbleKind";

interface BubbleAudioProps {
  media?: StoredMedia;
  /** The file, when the caller has it. Without it the play button rests. */
  src?: string;
  /** A voice note recorded in the app, not a music file. */
  isVoice: boolean;
}

/** The bars of the waveform: a fixed shape, the same for every audio. It is
 *  decoration (no level is read from the file). */
const WAVE = [
  40, 62, 35, 78, 52, 90, 44, 66, 30, 72, 58, 84, 38, 60, 46, 74, 34, 56, 80,
  42, 64, 36, 70, 50, 28, 54, 40, 32,
];

/**
 * An audio (`.baud`): a round blue play button, the waveform and the length.
 * A voice note says so with a microphone; a file, with headphones.
 */
export function BubbleAudio({ media, src: rawSrc, isVoice }: BubbleAudioProps) {
  const { t } = useTranslation("common");
  const src = safeMediaSrc(rawSrc);
  const audio = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const duration = formatDuration(media?.seconds);

  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    const stop = () => setIsPlaying(false);
    element.addEventListener("ended", stop);
    element.addEventListener("pause", stop);
    return () => {
      element.removeEventListener("ended", stop);
      element.removeEventListener("pause", stop);
    };
  }, [src]);

  const toggle = () => {
    const element = audio.current;
    if (!element) return;
    if (isPlaying) {
      element.pause();
      return;
    }
    void element.play().then(
      () => setIsPlaying(true),
      () => setIsPlaying(false),
    );
  };

  return (
    <chakra.span
      data-cy="bubble-audio"
      data-voice={isVoice || undefined}
      display="flex"
      alignItems="center"
      gap="2.5"
      pt="0.5"
      pb="1"
      w="236px"
      maxW="full"
    >
      <chakra.button
        type="button"
        onClick={toggle}
        disabled={!src}
        aria-label={isPlaying ? t("chat.pause") : t("chat.play")}
        aria-pressed={isPlaying}
        flexShrink={0}
        boxSize="8"
        borderRadius="full"
        display="flex"
        alignItems="center"
        justifyContent="center"
        ps={isPlaying ? "0" : "2px"}
        bg="chat.tick"
        color="chat.on-tick"
        cursor={src ? "pointer" : "default"}
        _focusVisible={{
          outline: "2px solid",
          outlineColor: "border.brand",
          outlineOffset: "2px",
        }}
      >
        <Icon boxSize="3.5" fill="currentColor" strokeWidth={0} aria-hidden>
          {isPlaying ? <FiPause /> : <FiPlay />}
        </Icon>
      </chakra.button>
      <chakra.span
        aria-hidden
        flex="1"
        display="flex"
        alignItems="center"
        gap="2px"
        h="26px"
      >
        {WAVE.map((height, index) => (
          <chakra.span
            key={index}
            flex="1"
            minW="2px"
            h={`${height}%`}
            borderRadius="2px"
            bg="chat.meta"
            opacity={0.55}
          />
        ))}
      </chakra.span>
      <chakra.span
        display="inline-flex"
        alignItems="center"
        gap="1"
        color="chat.meta"
        fontSize="xs"
      >
        <chakra.span
          role="img"
          aria-label={isVoice ? t("chat.voice") : t("chat.audio")}
          display="inline-flex"
        >
          <Icon boxSize="3">{isVoice ? <FiMic /> : <FiHeadphones />}</Icon>
        </chakra.span>
        {duration ? (
          <chakra.span fontVariantNumeric="tabular-nums">
            {duration}
          </chakra.span>
        ) : null}
      </chakra.span>
      {src ? <audio ref={audio} src={src} preload="none" /> : null}
    </chakra.span>
  );
}
