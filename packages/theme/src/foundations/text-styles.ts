import { defineTextStyles } from "@chakra-ui/react";

/**
 * Semantic text styles — the vocabulary components use instead of loose
 * `fontFamily` / `fontSize` / `letterSpacing` props. Values are the prototype's:
 *
 * - Titles: weight 600, `-0.015em` (`display` and the KPI tighten further).
 * - Body: weight 400 for text and 500 for labels, Inter's `-0.011em`.
 * - CAPS (`overline`): 11px, 600, `0.08em`, uppercase.
 * - Numbers compared vertically use `tabular-nums`.
 * - What a person copies (tokens, IDs, URLs, code) is `mono` (Geist Mono).
 *
 * The half steps of the prototype (11.5, 12.5, 13.5px) exist only here, so a
 * call site never writes a loose size. `numeric` and `mono` set no size: they
 * compose with the surrounding text (`<Text fontSize="xs" textStyle="mono">`).
 */
export const textStyles = defineTextStyles({
  /** The auth card title. */
  display: {
    value: {
      fontFamily: "heading",
      fontWeight: "600",
      fontSize: { base: "2xl", md: "4xl" },
      lineHeight: "1.15",
      letterSpacing: "-0.025em",
    },
  },
  /** Page, panel and dialog titles (`.ttl`). */
  title: {
    value: {
      fontFamily: "heading",
      fontWeight: "600",
      fontSize: "md",
      lineHeight: "1.3",
      letterSpacing: "-0.015em",
    },
  },
  /** A section title inside a panel (`.sec-t`). */
  sectionTitle: {
    value: {
      fontFamily: "heading",
      fontWeight: "600",
      fontSize: "0.84375rem",
      lineHeight: "1.35",
      letterSpacing: "-0.011em",
    },
  },
  /** The supporting line under a title (`.sec-d`). */
  subtitle: {
    value: {
      fontFamily: "body",
      fontWeight: "400",
      fontSize: "0.78125rem",
      lineHeight: "1.5",
      letterSpacing: "-0.011em",
    },
  },
  body: {
    value: {
      fontFamily: "body",
      fontWeight: "400",
      fontSize: "sm",
      lineHeight: "1.5",
      letterSpacing: "-0.011em",
    },
  },
  /** Form labels, emphasized inline text. */
  label: {
    value: {
      fontFamily: "body",
      fontWeight: "500",
      fontSize: "sm",
      lineHeight: "1.25rem",
      letterSpacing: "-0.011em",
    },
  },
  caption: {
    value: {
      fontFamily: "body",
      fontWeight: "400",
      fontSize: "xs",
      lineHeight: "1.5",
      letterSpacing: "-0.006em",
    },
  },
  /** A tab, a segmented option (`.tab`). */
  tab: {
    value: {
      fontFamily: "body",
      fontWeight: "500",
      fontSize: "0.84375rem",
      lineHeight: "1",
      letterSpacing: "-0.006em",
    },
  },
  /** A tag and the small print of a row (`.tag`, `.ro-l`). */
  tag: {
    value: {
      fontFamily: "body",
      fontWeight: "500",
      fontSize: "0.71875rem",
      lineHeight: "1",
      letterSpacing: "-0.006em",
    },
  },
  /** CAPS eyebrows and group labels (`.glabel`). */
  overline: {
    value: {
      fontFamily: "body",
      fontWeight: "600",
      fontSize: "2xs",
      lineHeight: "1.2",
      letterSpacing: "0.08em",
      textTransform: "uppercase",
    },
  },
  /** Highlighted inline number: counters, phones, times. */
  numeric: {
    value: {
      fontFamily: "heading",
      fontVariantNumeric: "tabular-nums",
      letterSpacing: "-0.01em",
    },
  },
  /** KPI value (`.mval`). */
  numericLg: {
    value: {
      fontFamily: "heading",
      fontWeight: "600",
      fontSize: "3xl",
      lineHeight: "1",
      letterSpacing: "-0.035em",
      fontVariantNumeric: "tabular-nums",
    },
  },
  /** Tokens, IDs, URLs, template names and code (Geist Mono). */
  mono: {
    value: {
      fontFamily: "mono",
      letterSpacing: "-0.02em",
      fontVariantNumeric: "tabular-nums",
    },
  },
  /** The text of a message bubble. */
  bubble: {
    value: {
      fontFamily: "body",
      fontWeight: "400",
      fontSize: "0.84375rem",
      lineHeight: "1.5",
      letterSpacing: "-0.011em",
    },
  },
  /** The time and the ticks inside a bubble (`.bm`). */
  bubbleMeta: {
    value: {
      fontFamily: "body",
      fontWeight: "400",
      fontSize: "0.65625rem",
      lineHeight: "1",
      letterSpacing: "0",
      fontVariantNumeric: "tabular-nums",
    },
  },
});
