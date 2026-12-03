import { chakra, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiAlertCircle,
  FiCheck,
  FiCheckCheck,
  FiClock,
} from "@/shared/components/icons";
import type { BubbleTick } from "./bubbleKind";

interface BubbleMetaProps {
  /** The time, already formatted ("14:05"). */
  time: string;
  tick: BubbleTick | null;
  isEdited?: boolean;
  /** Under a sticker or a heart: not floated into the text, on its own line. */
  isDetached?: boolean;
}

const TICK_ICON = {
  pending: FiClock,
  sent: FiCheck,
  delivered: FiCheckCheck,
  read: FiCheckCheck,
  played: FiCheckCheck,
  failed: FiAlertCircle,
} as const;

/**
 * The corner of a bubble (`.bm`): "Editada", the time and, on ours, how far
 * it got, in the bottom corner of the bubble. Read and played ticks are blue; a failed one is red.
 */
export function BubbleMeta({
  time,
  tick,
  isEdited = false,
  isDetached = false,
}: BubbleMetaProps) {
  const { t } = useTranslation("common");
  const TickIcon = tick ? TICK_ICON[tick] : null;
  const tickColor =
    tick === "read" || tick === "played"
      ? "chat.tick"
      : tick === "failed"
        ? "status.error.fg"
        : "chat.meta";

  const content = (
    <>
      {isEdited ? <chakra.span>{t("chat.edited")}</chakra.span> : null}
      <chakra.time>{time}</chakra.time>
      {TickIcon && tick ? (
        <chakra.span
          role="img"
          aria-label={t(`chat.status.${tick}`)}
          data-tick={tick}
          display="inline-flex"
        >
          <Icon
            boxSize={tick === "pending" ? "3" : "3.5"}
            color={tickColor}
            strokeWidth={2.2}
          >
            <TickIcon />
          </Icon>
        </chakra.span>
      ) : null}
    </>
  );
  const shape = {
    display: "inline-flex",
    alignItems: "center",
    gap: "3px",
    whiteSpace: "nowrap",
    textStyle: "bubbleMeta",
    fontVariantNumeric: "tabular-nums",
  } as const;

  if (isDetached) {
    return (
      <chakra.span
        data-cy="bubble-meta"
        {...shape}
        color="chat.meta"
        alignSelf="flex-end"
        mt="1"
      >
        {content}
      </chakra.span>
    );
  }

  // As on WhatsApp: the corner is pinned to the bottom of the bubble, under
  // the baseline of the last line, and an invisible spacer as wide as it at
  // the end of the text keeps its room, so a short message stays on one line
  // and a long one pushes the corner to a line of its own. The spacer's text
  // is drawn by CSS: the time is in the page once.
  const spacerText = [isEdited ? t("chat.edited") : null, time]
    .filter(Boolean)
    .join(" ");
  return (
    <>
      <chakra.span
        aria-hidden
        {...shape}
        display="inline-block"
        visibility="hidden"
        ms="2"
        // The tick: its 14px and the gap before it.
        pe={TickIcon ? "17px" : undefined}
        h="2"
        data-spacer={spacerText}
        _after={{ content: "attr(data-spacer)" }}
      />
      <chakra.span
        data-cy="bubble-meta"
        {...shape}
        color="chat.meta"
        position="absolute"
        insetEnd="9px"
        bottom="5px"
      >
        {content}
      </chakra.span>
    </>
  );
}
