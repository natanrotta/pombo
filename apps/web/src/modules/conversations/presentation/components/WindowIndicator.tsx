import { memo } from "react";
import { chakra } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type {
  MessagingWindow,
  WindowBand,
} from "@/modules/conversations/presentation/hooks/useMessagingWindow";

const TONES: Record<WindowBand, string> = {
  open: "status.success.fg",
  ending: "status.warning.fg",
  expiring: "status.error.fg",
  closed: "text.muted",
};

/** The ping of the dot: slow while open, fast when it is about to close,
 *  none once closed. */
const PING: Record<WindowBand, string | undefined> = {
  open: "pingo-ping 2s cubic-bezier(0, 0, 0.2, 1) infinite",
  ending: "pingo-ping 2s cubic-bezier(0, 0, 0.2, 1) infinite",
  expiring: "pingo-ping 1.1s cubic-bezier(0, 0, 0.2, 1) infinite",
  closed: undefined,
};

/** The shortest the bar's fill gets while open, so it never looks empty. */
const MIN_FILL = 0.03;

const timeLeft = (minutes: number): string =>
  `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;

interface WindowIndicatorProps {
  window: MessagingWindow;
}

/**
 * The 24 h window in the header of a conversation (`.win`): a dot, what the
 * window is ("Janela de 24 h", "Janela termina em", "Janela fechada"), the
 * time left, and a bar of how much of the day is left. Green, violet under
 * 8 h, red under 2 h, gray once closed.
 */
export const WindowIndicator = memo(function WindowIndicator({
  window: messagingWindow,
}: WindowIndicatorProps) {
  const { t } = useTranslation("conversations");
  const { band, minutesLeft, fraction } = messagingWindow;
  const isClosed = band === "closed";
  const tone = TONES[band];
  const caption = t(
    isClosed
      ? "window.closedCaption"
      : band === "expiring"
        ? "window.endsIn"
        : "window.caption",
  );

  return (
    <chakra.span
      data-cy="window-indicator"
      data-band={band}
      title={t("window.hint")}
      display="inline-flex"
      alignItems="center"
      gap="9px"
      h="9"
      ps="11px"
      pe="3"
      borderRadius="10px"
      bg="bg.panel"
      boxShadow="inset 0 0 0 1px {colors.border.default}, {shadows.xs}"
      color={tone}
      flexShrink={0}
    >
      <chakra.span
        aria-hidden
        position="relative"
        boxSize="7px"
        borderRadius="full"
        bg="currentColor"
        flexShrink={0}
        _after={
          PING[band]
            ? {
                content: '""',
                position: "absolute",
                inset: 0,
                borderRadius: "full",
                bg: "currentColor",
                animation: PING[band],
                _motionReduce: { animation: "none", opacity: 0 },
              }
            : undefined
        }
      />
      <chakra.span display="flex" flexDirection="column" gap="3px" minW="104px">
        <chakra.span
          display="flex"
          alignItems="baseline"
          gap="1.5"
          lineHeight="1"
        >
          <chakra.span fontSize="2xs" fontWeight="500" color="text.muted">
            {caption}
          </chakra.span>
          <chakra.span flex="1" />
          <chakra.span
            textStyle="numeric"
            fontSize="xs"
            fontWeight="650"
            letterSpacing="-0.01em"
          >
            {isClosed ? t("window.closed") : timeLeft(minutesLeft)}
          </chakra.span>
        </chakra.span>
        <chakra.span
          aria-hidden
          display="block"
          h="3px"
          borderRadius="2px"
          overflow="hidden"
          bg="bg.hover"
        >
          <chakra.span
            display="block"
            h="full"
            borderRadius="2px"
            bg="currentColor"
            w={`${(isClosed ? 0 : Math.max(MIN_FILL, fraction)) * 100}%`}
            transition="width 0.6s cubic-bezier(0.2, 0.8, 0.2, 1)"
            _motionReduce={{ transition: "none" }}
          />
        </chakra.span>
      </chakra.span>
    </chakra.span>
  );
});
