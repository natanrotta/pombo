import { defineGlobalStyles } from "@chakra-ui/react";

/**
 * The typography baseline every surface shares.
 *
 * - `h1–h6` sit on the heading family with the title tracking.
 * - **No italic anywhere.** `em`/`i` keep their meaning in the markup but draw
 *   upright, with the emphasis carried by weight. No italic face is loaded, so
 *   this is also what stops the browser from faking one.
 * - `code`, `kbd`, `samp` and `pre` draw on Geist Mono.
 *
 * `body` is intentionally absent: each app sets its own surface.
 */
export const typographyGlobalCss = defineGlobalStyles({
  "h1, h2, h3, h4, h5, h6": {
    fontFamily: "heading",
    letterSpacing: "-0.015em",
    lineHeight: "1.3",
  },
  "em, i, cite, dfn, var, address": { fontStyle: "normal" },
  "em, i": { fontWeight: "500" },
  // The UA sheet draws `strong`/`b` at 700 ("bolder"); the system's strongest
  // emphasis inside running text is 600.
  "strong, b": { fontWeight: "600" },
  // Emphasis inside something already heavier (bold text, a title) keeps that
  // weight — `<strong><em>` must not drop from 700 to 600.
  ":is(strong, b, h1, h2, h3, h4, h5, h6) :is(em, i)": {
    fontWeight: "inherit",
  },
  "code, kbd, samp, pre": { fontFamily: "mono", letterSpacing: "-0.02em" },
});

/**
 * Reduced motion: every CSS animation and transition collapses to an instant.
 * Not `animation: none`: an overlay waits for `animationend` to unmount, so
 * the animation must still run, only in no time. Framer Motion reads the same
 * preference through the app's `MotionConfig reducedMotion="user"`.
 */
export const motionGlobalCss = defineGlobalStyles({
  "*, *::before, *::after": {
    "@media (prefers-reduced-motion: reduce)": {
      animationDuration: "0.01ms !important",
      animationIterationCount: "1 !important",
      animationDelay: "0ms !important",
      transitionDuration: "0.01ms !important",
      transitionDelay: "0ms !important",
      scrollBehavior: "auto !important",
    },
  },
});

/**
 * Every control a person can click shows the hand, the same everywhere: native
 * buttons (the UA default is the arrow), links, and the ARIA roles Chakra and
 * the app give to clickable surfaces (tabs, menu items, options, switches).
 * A disabled one shows `not-allowed` instead.
 *
 * Wrapped in `:where()`, so the rule has zero specificity and sits in the base
 * layer: a recipe or a call site's `cursor` (a drag handle's `grab`) still wins.
 * A clickable surface without one of these roles sets `cursor="pointer"` itself.
 */
const CLICKABLE = [
  "button",
  "a[href]",
  "summary",
  "select",
  "label[for]",
  "label:has(> input:is([type='checkbox'], [type='radio']))",
  "input:is([type='checkbox'], [type='radio'], [type='file'], [type='color'], [type='range'], [type='submit'], [type='button'], [type='reset'])",
  "[role='button']",
  "[role='link']",
  "[role='tab']",
  "[role='menuitem']",
  "[role='menuitemcheckbox']",
  "[role='menuitemradio']",
  "[role='option']",
  "[role='switch']",
  "[role='checkbox']",
  "[role='radio']",
].join(", ");

export const interactionGlobalCss = defineGlobalStyles({
  [`:where(${CLICKABLE})`]: { cursor: "pointer" },
  [`:where(${CLICKABLE}):where(:disabled, [aria-disabled='true'], [data-disabled])`]:
    { cursor: "not-allowed" },
});
