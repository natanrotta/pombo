import {
  createSystem,
  defaultConfig,
  defineConfig,
  defineRecipe,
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

// The web app's button sizes, one step tighter than the shared theme.
const webButtonRecipe = defineRecipe({
  variants: {
    size: {
      "2xs": { h: "6", minW: "6", px: "2" },
      xs: { h: "7", minW: "7", px: "2.5" },
      sm: { h: "8", minW: "8", px: "3" },
      md: { h: "9", minW: "9", px: "3.5" },
      lg: { h: "10", minW: "10", px: "4", textStyle: "sm" },
      xl: { h: "11", minW: "11", px: "5", textStyle: "sm" },
    },
  },
});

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
  },
});

const config = defineConfig({
  globalCss: {
    html: {
      // Geist at 400/500 renders thinner and crisper on macOS this way. The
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
      minH: "100vh",
    },
    "::selection": { bg: "bg.active", color: "text.primary" },
    // Thin, neutral scrollbars: the default thick ones are the loudest chrome
    // on a quiet page.
    "*": {
      scrollbarWidth: "thin",
      scrollbarColor: "var(--chakra-colors-border-strong) transparent",
    },
    // An empty field never reads like a filled (or bold) value.
    "*::placeholder": { color: "text.placeholder", fontWeight: "400" },
  },
  theme: {
    recipes: { button: webButtonRecipe },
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
