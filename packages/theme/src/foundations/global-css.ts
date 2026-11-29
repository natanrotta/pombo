import { defineGlobalStyles } from "@chakra-ui/react";

/**
 * The typography baseline every surface shares.
 *
 * - `h1–h6` sit on the heading family with the title tracking. `h1` (the screen
 *   title) tightens one more notch.
 * - **No italic anywhere.** `em`/`i` keep their meaning in the markup but draw
 *   upright, with the emphasis carried by weight. No italic face is loaded, so
 *   this is also what stops the browser from faking one.
 *
 * `body` is intentionally absent: each app sets its own surface.
 */
export const typographyGlobalCss = defineGlobalStyles({
  "h1, h2, h3, h4, h5, h6": {
    fontFamily: "heading",
    letterSpacing: "-0.02em",
    lineHeight: "1.2",
  },
  h1: { letterSpacing: "-0.025em" },
  "em, i, cite, dfn, var, address": { fontStyle: "normal" },
  "em, i": { fontWeight: "500" },
  // The UA sheet draws `strong`/`b` at 700 ("bolder"); the system's strongest
  // emphasis inside running text is 600.
  "strong, b": { fontWeight: "600" },
  // Emphasis inside something already heavier (bold text, a title) keeps that
  // weight — `<strong><em>` must not drop from 700 to 600.
  ":is(strong, b, h1, h2, h3, h4, h5, h6) :is(em, i)": { fontWeight: "inherit" },
});
