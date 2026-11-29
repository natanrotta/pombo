import { defineTokens } from "@chakra-ui/react";

/**
 * One typeface carries the whole Pingo type system: Geist.
 *
 * - `body` (Geist 400/500/600) carries every piece of interface text: lists,
 *   forms, buttons, labels, tables and messages. 500 is the interface
 *   weight — labels, nav, buttons — and 400 is reading text.
 * - `heading` is the same family at 600/700, so titles and highlighted numbers
 *   (counters, phones, times) differ by weight and tracking, never by
 *   a second face.
 *
 * The family name must match the `@font-face` declarations the apps load from
 * `@pingo/theme/fonts`.
 *
 * `mono` is not another family: Chakra's own `Code`/`Kbd` recipes read the
 * token, so it is pointed at the body stack instead of leaking a monospace
 * face into the UI. Nothing in the apps should ask for `fontFamily="mono"`.
 */
const BODY_STACK = '"Geist Sans", "Geist", system-ui, sans-serif';

export const fonts = defineTokens.fonts({
  heading: { value: BODY_STACK },
  body: { value: BODY_STACK },
  mono: { value: BODY_STACK },
});

// The type scale, in rem so the browser font size scales every step
// proportionally. 14px is the reading size of the interface; the
// steps climb by roughly 1.07–1.15 so hierarchy comes from size and color,
// not from weight. Untouched keys (5xl+) keep Chakra's defaults.
export const fontSizes = defineTokens.fontSizes({
  "2xs": { value: "0.6875rem" }, // 11px — micro labels, badges
  xs: { value: "0.75rem" }, // 12px — captions, helper text, field labels
  sm: { value: "0.875rem" }, // 14px — body default
  md: { value: "0.9375rem" }, // 15px — emphasized body, card titles
  lg: { value: "1.0625rem" }, // 17px
  xl: { value: "1.1875rem" }, // 19px
  "2xl": { value: "1.375rem" }, // 22px — section titles
  "3xl": { value: "1.625rem" }, // 26px — screen titles
  "4xl": { value: "2rem" }, // 32px — KPIs
});

/**
 * Geist is loaded at 400, 500, 600 and 700. The extreme names are remapped
 * onto loaded weights so a Chakra recipe that asks for `light` or `extrabold`
 * renders a real face instead of a browser-synthesized one. Call sites use the
 * numbers directly.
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
