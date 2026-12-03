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
 * it got. It floats at the end of the last line of text, so a short message
 * keeps a single line. Read and played ticks are blue; a failed one is red.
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

  return (
    <chakra.span
      data-cy="bubble-meta"
      display="inline-flex"
      alignItems="center"
      gap="3px"
      whiteSpace="nowrap"
      textStyle="bubbleMeta"
      color="chat.meta"
      fontVariantNumeric="tabular-nums"
      {...(isDetached
        ? { alignSelf: "flex-end", mt: "1" }
        : {
            float: "right",
            position: "relative",
            top: "5px",
            mt: "-2px",
            me: "-3px",
            ms: "3",
          })}
    >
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
    </chakra.span>
  );
}
