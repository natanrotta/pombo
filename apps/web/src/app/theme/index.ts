import {
  createSystem,
  defaultConfig,
  defineConfig,
  defineSlotRecipe,
} from "@chakra-ui/react";
import { fieldAnatomy } from "@chakra-ui/react/anatomy";
// Palettes, semantic aliases, type scale, radii, elevation, motion and the
// component recipes live in `@pingo/theme`. Everything below is web-only.
import { pingoThemeConfig } from "@pingo/theme";

/**
 * Preserved from the pre-v3 theme so a returning user keeps the color mode they
 * chose. Consumed by the `next-themes` provider (`storageKey`) in
 * `components/ui/provider`, which also keeps `defaultTheme="system"` — the OS
 * preference wins on the very first visit, the explicit choice sticks after.
 */
export const COLOR_MODE_STORAGE_KEY = "pingo-color-mode";

// Every form label reads the same: a small, medium-weight caption, one step
// under the field's own text — never a second headline in the card.
const webFieldRecipe = defineSlotRecipe({
  slots: fieldAnatomy.keys(),
  base: {
    label: {
      fontSize: "xs",
      fontWeight: "500",
      color: "text.secondary",
      lineHeight: "1.4",
    },
    helperText: { fontSize: "xs", color: "text.muted", lineHeight: "1.5" },
    errorText: { fontSize: "xs", color: "status.error.fg", lineHeight: "1.5" },
  },
});

const config = defineConfig({
  globalCss: {
    html: {
      // Inter renders thinner and crisper on macOS this way. The
      // vendor-prefixed names are outside Chakra's typed props: spread in.
      ...{
        WebkitFontSmoothing: "antialiased",
        MozOsxFontSmoothing: "grayscale",
      },
      textRendering: "optimizeLegibility",
    },
    body: {
      bg: "bg.canvas",
      color: "text.primary",
      fontFamily: "body",
      fontSize: "sm",
      letterSpacing: "-0.011em",
      // Inter's alternates the prototype turns on: the open digits (cv11) and
      // the straight-sided forms (ss01, ss03).
      fontFeatureSettings: '"cv11", "ss01", "ss03"',
      fontOpticalSizing: "auto",
      // The app shell is exactly this tall, so the document never scrolls.
      minH: "100dvh",
    },
    "::selection": { bg: "bg.active", color: "text.primary" },
    // Thin, neutral scrollbars: the default thick ones are the loudest chrome
    // on a quiet page.
    "*": {
      scrollbarWidth: "thin",
      scrollbarColor: "var(--chakra-colors-border-strong) transparent",
    },
    // The notice at the bottom of the screen (`components/ui/toaster`): over
    // the panel beside the rail, and above the bottom navigation.
    "html:has([data-app-shell][data-layout=wide])": {
      "--toast-inset-start": "76px",
      "--toast-inset-end": "20px",
      "--toast-inset-bottom": "26px",
    },
    "html:has([data-app-shell][data-layout=narrow])": {
      // The bottom navigation grows by the home indicator's inset.
      "--toast-inset-bottom": "calc(72px + env(safe-area-inset-bottom))",
    },
    // An empty field never reads like a filled (or bold) value.
    "*::placeholder": { color: "text.placeholder", fontWeight: "400" },
  },
  theme: {
    slotRecipes: { field: webFieldRecipe },
    keyframes: {
      // A live device breathes; nothing else in the UI glows.
      livePulse: {
        "0%, 100%": { boxShadow: "var(--chakra-shadows-shadow-live-low)" },
        "50%": { boxShadow: "var(--chakra-shadows-shadow-live-high)" },
      },
      // A transient state (pairing, sending) blinks its dot.
      statusBlink: {
        "0%, 100%": { opacity: "1" },
        "50%": { opacity: "0.35" },
      },
    },
  },
});

export const system = createSystem(defaultConfig, pingoThemeConfig, config);
