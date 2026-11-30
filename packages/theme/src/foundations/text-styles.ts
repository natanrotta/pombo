import { defineTextStyles } from "@chakra-ui/react";

/**
 * Semantic text styles — the vocabulary components use instead of loose
 * `fontFamily` / `letterSpacing` props.
 *
 * Rules they encode (the source of truth is the type system table):
 * - Titles: `heading`, weight 500 (the screen h1, `display`, 600),
 *   `lineHeight: 1.2`, `-0.02em` (`display` tightens to `-0.025em`).
 * - Body: `body`, weight 400 for text and 500 for emphasis/labels,
 *   `letterSpacing: normal`. Never 300, never italic, bold (700) nowhere.
 * - CAPS (`overline`): `body` 500, 11px, `0.08em`, uppercase.
 * - Numbers compared vertically use `tabular-nums`; highlighted numbers
 *   (`numeric`, `numericLg`) also switch to the `heading` family.
 *
 * `numeric` deliberately sets no size or weight so it composes with whatever
 * the surrounding text already uses: `<Text fontSize="sm" textStyle="numeric">`.
 */
export const textStyles = defineTextStyles({
  /** Screen h1. */
  display: {
    value: {
      fontFamily: "heading",
      fontWeight: "600",
      fontSize: { base: "2xl", md: "3xl" },
      lineHeight: "1.2",
      letterSpacing: "-0.025em",
    },
  },
  /** Card, modal and section titles. */
  title: {
    value: {
      fontFamily: "heading",
      fontWeight: "500",
      fontSize: "md",
      lineHeight: "1.2",
      letterSpacing: "-0.02em",
    },
  },
  /** The supporting line under a title. */
  subtitle: {
    value: {
      fontFamily: "body",
      fontWeight: "500",
      fontSize: "sm",
      lineHeight: "1.4",
      letterSpacing: "normal",
    },
  },
  body: {
    value: {
      fontFamily: "body",
      fontWeight: "400",
      fontSize: "sm",
      lineHeight: "1.6",
      letterSpacing: "normal",
    },
  },
  /** Form labels, table headers, emphasized inline text. */
  label: {
    value: {
      fontFamily: "body",
      fontWeight: "500",
      fontSize: "sm",
      lineHeight: "1.25rem",
      letterSpacing: "normal",
    },
  },
  caption: {
    value: {
      fontFamily: "body",
      fontWeight: "400",
      fontSize: "xs",
      lineHeight: "1.4",
      letterSpacing: "normal",
    },
  },
  /** CAPS eyebrows and section labels. */
  overline: {
    value: {
      fontFamily: "body",
      fontWeight: "500",
      fontSize: "11px",
      lineHeight: "1.2",
      letterSpacing: "0.08em",
      textTransform: "uppercase",
    },
  },
  /** Highlighted inline number: counters, phones, tokens, times. */
  numeric: {
    value: {
      fontFamily: "heading",
      fontVariantNumeric: "tabular-nums",
      letterSpacing: "-0.01em",
    },
  },
  /** KPI value. */
  numericLg: {
    value: {
      fontFamily: "heading",
      fontWeight: "500",
      fontSize: { base: "2xl", md: "3xl" },
      lineHeight: "1.1",
      letterSpacing: "-0.02em",
      fontVariantNumeric: "tabular-nums",
    },
  },
});
