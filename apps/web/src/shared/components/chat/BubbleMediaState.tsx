import { useState } from "react";
import { chakra, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiAlertCircle,
  FiClock,
  FiRefreshCw,
  FiSlash,
} from "@/shared/components/icons";
import type { MediaLoadState } from "./useMediaLoad";

interface BubbleMediaStateProps {
  state: Exclude<MediaLoadState, "ready">;
  /** Offered when the file did not load, and while Pingo is still getting
   *  it (in case the news that it is ready never comes). */
  onRetry: () => void;
  /** How it sits: over the box the picture would take (`box`), in a small
   *  box (`compact`, a sticker's), or as one line under a player (`inline`,
   *  an audio's). */
  variant?: "box" | "compact" | "inline";
}

const ICONS = {
  preparing: FiClock,
  failed: FiAlertCircle,
  unavailable: FiSlash,
} as const;

/**
 * What a picture's box says when the picture is not there: Pingo is still
 * getting it, it did not load (with a retry), or the channel no longer has
 * it. Over a picture it fills the box the picture would have taken, so
 * nothing moves.
 */
export function BubbleMediaState({
  state,
  onRetry,
  variant = "box",
}: BubbleMediaStateProps) {
  const { t } = useTranslation("common");
  const StateIcon = ICONS[state];
  const isCompact = variant === "compact";
  const isInline = variant === "inline";

  return (
    <chakra.span
      data-cy="bubble-media-state"
      data-state={state}
      position={isInline ? "static" : "absolute"}
      inset={isInline ? undefined : "0"}
      display="flex"
      flexDirection={isInline ? "row" : "column"}
      alignItems="center"
      justifyContent={isInline ? "flex-start" : "center"}
      gap={isCompact ? "1" : "1.5"}
      px={isInline ? "0" : "3"}
      textAlign={isInline ? "start" : "center"}
      color="chat.meta"
      fontSize={isCompact ? "2xs" : "xs"}
      lineHeight="1.35"
    >
      <Icon
        boxSize={isInline ? "3" : isCompact ? "4" : "5"}
        strokeWidth={1.6}
        aria-hidden
      >
        <StateIcon />
      </Icon>
      <chakra.span>{t(`chat.mediaState.${state}`)}</chakra.span>
      {state !== "unavailable" ? (
        <chakra.button
          type="button"
          data-cy="media-retry"
          onClick={onRetry}
          display="inline-flex"
          alignItems="center"
          gap="1"
          px="2"
          py="0.5"
          ms={isInline ? "1" : undefined}
          borderRadius="md"
          fontWeight="500"
          color="chat.text"
          bg="chat.wash"
          _hover={{ bg: "bg.hover" }}
          _focusVisible={{
            outline: "2px solid",
            outlineColor: "border.brand",
            outlineOffset: "2px",
          }}
        >
          <Icon boxSize="3" aria-hidden>
            <FiRefreshCw />
          </Icon>
          {t("actions.retry")}
        </chakra.button>
      ) : null}
    </chakra.span>
  );
}

/**
 * A polite live region that says only how a wait for a file ended: once it
 * leaves `preparing`, "ready" or "did not load". Nothing else is announced,
 * so a conversation full of files stays quiet. It must stay mounted while the
 * bubble changes state, or the change is not heard.
 */
export function MediaStateAnnouncer({ state }: { state: MediaLoadState }) {
  const { t } = useTranslation("common");
  const [seen, setSeen] = useState(state);
  const [news, setNews] = useState<"ready" | "failed" | null>(null);
  if (seen !== state) {
    setSeen(state);
    setNews(
      seen === "preparing" && (state === "ready" || state === "failed")
        ? state
        : null,
    );
  }

  return (
    <chakra.span srOnly aria-live="polite" data-cy="media-state-news">
      {news ? t(`chat.mediaState.${news}`) : ""}
    </chakra.span>
  );
}
