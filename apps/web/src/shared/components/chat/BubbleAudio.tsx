import { useCallback, useRef, useState } from "react";
import { chakra, Icon } from "@chakra-ui/react";
import type { MediaStatus, StoredMedia } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import {
  FiHeadphones,
  FiMic,
  FiPause,
  FiPlay,
} from "@/shared/components/icons";
import { BubbleMediaState, MediaStateAnnouncer } from "./BubbleMediaState";
import { formatDuration, safeMediaSrc } from "./bubbleKind";
import { useMediaLoad } from "./useMediaLoad";

interface BubbleAudioProps {
  media?: StoredMedia;
  /** The file, when the caller has it. Without it the play button rests. */
  src?: string;
  /** Where the API has the file (`MessageMediaDTO.status`). */
  status?: MediaStatus;
  /** A voice note recorded in the app, not a music file. */
  isVoice: boolean;
}

/** The bars of the waveform: a fixed shape, the same for every audio. It is
 *  decoration (no level is read from the file); it fills as it plays. */
const WAVE = [
  40, 62, 35, 78, 52, 90, 44, 66, 30, 72, 58, 84, 38, 60, 46, 74, 34, 56, 80,
  42, 64, 36, 70, 50, 28, 54, 40, 32,
];

/** The audio playing on the page: one at a time, as on the phone. */
let playing: HTMLAudioElement | null = null;

/**
 * An audio (`.baud`): a round blue play button, the waveform and the time.
 * A voice note says so with a microphone; a file, with headphones.
 *
 * The waveform is the progress: it fills as it plays, and it is a slider
 * (arrows, Home, End, or a click) that moves through the audio once its
 * length is known. The time is the length at rest and the position while it
 * plays. The file is fetched only when it is played. Playing one pauses the
 * one that was playing. It lives in its line: a line that leaves the
 * conversation's window (or the screen) stops its sound.
 */
export function BubbleAudio({
  media,
  src: rawSrc,
  status,
  isVoice,
}: BubbleAudioProps) {
  const { t } = useTranslation("common");
  const src = status === "unavailable" ? undefined : safeMediaSrc(rawSrc);
  const load = useMediaLoad(src, status);
  const audio = useRef<HTMLAudioElement | null>(null);
  // An element that leaves the page (its line left the list's window, or a
  // retry replaced it) is no longer the one playing.
  const attachAudio = useCallback((element: HTMLAudioElement | null) => {
    audio.current = element;
    return () => {
      if (playing === element) playing = null;
      audio.current = null;
    };
  }, []);
  const [isPlaying, setIsPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [loadedLength, setLoadedLength] = useState<number | null>(null);
  const length =
    loadedLength ??
    (media?.seconds !== undefined && media.seconds > 0 ? media.seconds : null);
  const canPlay = Boolean(src) && load.state === "ready";
  const progress = length ? Math.min(1, position / length) : 0;
  const hasStarted = isPlaying || position > 0;
  const time = formatDuration(hasStarted ? position : (length ?? undefined));
  const lengthText = formatDuration(length ?? undefined);

  const toggle = () => {
    const element = audio.current;
    if (!element) return;
    if (isPlaying) {
      element.pause();
      return;
    }
    void element.play().catch(() => setIsPlaying(false));
  };

  const seek = (seconds: number) => {
    const element = audio.current;
    if (!element || !length) return;
    const to = Math.max(0, Math.min(length, seconds));
    element.currentTime = to;
    setPosition(to);
  };

  const kindLabel = isVoice ? t("chat.voice") : t("chat.audio");

  return (
    <chakra.span
      data-cy="bubble-audio"
      data-voice={isVoice || undefined}
      display="flex"
      flexDirection="column"
      gap="1"
      pt="0.5"
      pb="1"
      w="236px"
      maxW="full"
    >
      <chakra.span display="flex" alignItems="center" gap="2.5">
        <chakra.button
          type="button"
          onClick={toggle}
          disabled={!canPlay}
          aria-label={t(
            isVoice
              ? isPlaying
                ? "chat.player.voice.pause"
                : "chat.player.voice.play"
              : isPlaying
                ? "chat.player.audio.pause"
                : "chat.player.audio.play",
          )}
          flexShrink={0}
          boxSize="8"
          borderRadius="full"
          display="flex"
          alignItems="center"
          justifyContent="center"
          ps={isPlaying ? "0" : "2px"}
          bg="chat.tick"
          color="chat.on-tick"
          opacity={canPlay ? 1 : 0.5}
          cursor={canPlay ? "pointer" : "default"}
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
          position="relative"
          flex="1"
          display="flex"
          alignItems="center"
          gap="2px"
          h="26px"
        >
          {WAVE.map((height, index) => (
            <chakra.span
              key={index}
              aria-hidden
              flex="1"
              minW="2px"
              h={`${height}%`}
              borderRadius="2px"
              bg={
                (index + 0.5) / WAVE.length <= progress
                  ? "chat.tick"
                  : "chat.meta"
              }
              opacity={(index + 0.5) / WAVE.length <= progress ? 1 : 0.55}
            />
          ))}
          <chakra.input
            type="range"
            className="peer"
            data-cy="audio-seek"
            min={0}
            max={length ?? 0}
            step={1}
            value={Math.round(position)}
            disabled={!canPlay || !length}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label={t(
              isVoice
                ? "chat.player.voice.position"
                : "chat.player.audio.position",
            )}
            aria-valuetext={t("chat.audioPositionValue", {
              position: formatDuration(position) ?? "0:00",
              length: lengthText ?? "",
            })}
            position="absolute"
            inset="0"
            w="full"
            h="full"
            m="0"
            opacity={0}
            cursor={canPlay && length ? "pointer" : "default"}
          />
          {/* The slider is invisible over the waveform: its focus ring is
              drawn around the waveform instead. */}
          <chakra.span
            aria-hidden
            position="absolute"
            inset="0"
            borderRadius="sm"
            pointerEvents="none"
            _peerFocusVisible={{
              outline: "2px solid",
              outlineColor: "border.brand",
              outlineOffset: "2px",
            }}
          />
        </chakra.span>
        <chakra.span
          display="inline-flex"
          alignItems="center"
          gap="1"
          color="chat.meta"
          fontSize="xs"
        >
          <chakra.span role="img" aria-label={kindLabel} display="inline-flex">
            <Icon boxSize="3">{isVoice ? <FiMic /> : <FiHeadphones />}</Icon>
          </chakra.span>
          {time ? (
            <chakra.span
              data-cy="audio-time"
              fontVariantNumeric="tabular-nums"
              minW="7"
            >
              {time}
            </chakra.span>
          ) : null}
        </chakra.span>
      </chakra.span>
      {load.state !== "ready" ? (
        <BubbleMediaState
          state={load.state}
          onRetry={load.retry}
          variant="inline"
        />
      ) : null}
      <MediaStateAnnouncer state={load.state} />
      {src && load.state === "ready" ? (
        <audio
          key={load.attempt}
          ref={attachAudio}
          src={src}
          preload="none"
          onPlay={(event) => {
            const element = event.currentTarget;
            if (playing && playing !== element) playing.pause();
            playing = element;
            setIsPlaying(true);
          }}
          onPause={(event) => {
            if (playing === event.currentTarget) playing = null;
            setIsPlaying(false);
          }}
          onEnded={() => {
            setIsPlaying(false);
            setPosition(0);
          }}
          onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
          onLoadedMetadata={(event) => {
            const seconds = event.currentTarget.duration;
            if (Number.isFinite(seconds) && seconds > 0)
              setLoadedLength(seconds);
          }}
          onError={() => {
            setIsPlaying(false);
            setPosition(0);
            load.onError();
          }}
        />
      ) : null}
    </chakra.span>
  );
}
