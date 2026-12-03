import { defineTokens } from "@chakra-ui/react";

/**
 * Two faces carry the Pingo type system:
 *
 * - **Inter** (variable, with its optical sizes) carries every piece of
 *   interface text. `heading` is the same family: titles differ by size,
 *   weight and tracking, never by a second face. 500 is the interface weight
 *   (labels, nav, buttons), 400 is reading text and 600 marks titles.
 * - **Geist Mono** carries what a person copies or compares character by
 *   character: tokens, IDs, URLs, phone numbers in a field, code. Reach it
 *   through `textStyle="mono"`, never `fontFamily` at a call site.
 *
 * The family names must match the `@font-face` declarations the apps load from
 * `@pingo/theme/fonts`.
 */
const SANS_STACK = '"Inter Variable", "Inter", system-ui, sans-serif';
const MONO_STACK =
  '"Geist Mono", ui-monospace, "SFMono-Regular", Menlo, monospace';

export const fonts = defineTokens.fonts({
  heading: { value: SANS_STACK },
  body: { value: SANS_STACK },
  mono: { value: MONO_STACK },
});

// The prototype's dense scale, in rem so the browser font size scales every
// step proportionally. 13px is the reading size of the interface; the half
// steps it also uses (11.5, 12.5, 13.5) live in the text styles. Untouched keys
// (5xl+) keep Chakra's defaults.
export const fontSizes = defineTokens.fontSizes({
  "2xs": { value: "0.6875rem" }, // 11px — micro labels, counters
  xs: { value: "0.75rem" }, // 12px — captions, helper text, field labels
  sm: { value: "0.8125rem" }, // 13px — body default
  md: { value: "0.875rem" }, // 14px — page, panel and dialog titles
  lg: { value: "0.9375rem" }, // 15px
  xl: { value: "1.0625rem" }, // 17px
  "2xl": { value: "1.25rem" }, // 20px — section titles
  "3xl": { value: "1.4375rem" }, // 23px — KPIs
  "4xl": { value: "1.75rem" }, // 28px — the auth card title
});

/**
 * Inter is variable, so every weight exists; the extreme names are still
 * folded onto the four the design uses, so a Chakra recipe that asks for
 * `light` or `extrabold` keeps the interface's rhythm.
 */
export const fontWeights = defineTokens.fontWeights({
  thin: { value: "400" },
  extralight: { value: "400" },
  light: { value: "400" },
  normal: { value: "400" },
  medium: { value: "500" },
  semibold: { value: "600" },
  bold: { value: "700" },
  extrabold: { value: "700" },
  black: { value: "700" },
});

// Inter's own tracking at the interface sizes (`-0.011em`), tighter titles.
export const letterSpacings = defineTokens.letterSpacings({
  tighter: { value: "-0.035em" },
  tight: { value: "-0.015em" },
  normal: { value: "-0.011em" },
  wide: { value: "0.02em" },
  wider: { value: "0.08em" },
});
