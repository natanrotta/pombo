import { defineConfig } from "@chakra-ui/react";

import { animationStyles, keyframes } from "./foundations/animations";
import { colors } from "./foundations/colors";
import { typographyGlobalCss } from "./foundations/global-css";
import { radii } from "./foundations/radii";
import {
  badgeRecipe,
  buttonRecipe,
  headingRecipe,
  inputRecipe,
  textareaRecipe,
} from "./foundations/recipes";
import { semanticTokens } from "./foundations/semantic-tokens";
import {
  cardSlotRecipe,
  comboboxSlotRecipe,
  dialogSlotRecipe,
  drawerSlotRecipe,
  hoverCardSlotRecipe,
  menuSlotRecipe,
  popoverSlotRecipe,
  selectSlotRecipe,
  tabsSlotRecipe,
  tooltipSlotRecipe,
} from "./foundations/slot-recipes";
import { textStyles } from "./foundations/text-styles";
import { fonts, fontSizes, fontWeights } from "./foundations/typography";

/**
 * The Pombo design system, as a Chakra v3 config fragment.
 *
 * This package owns WHAT the brand looks like — palettes, semantic aliases,
 * type scale, radii, elevation, motion and the component recipes. The only
 * `globalCss` it ships is the typography baseline (`h1–h6` on the heading
 * family, `em`/`i` upright). Anything about a specific surface (`body`,
 * color-mode plumbing, app-only overrides) stays in the app. A consumer
 * composes its own system on top:
 *
 * ```ts
 * export const system = createSystem(defaultConfig, pomboThemeConfig, appConfig);
 * ```
 *
 * `createSystem` deep-merges left to right, so the app config layers over these
 * foundations without forking them. The app's theme specs guard the result
 * (`apps/web/src/app/theme/*Contract.spec.ts`).
 */
export const pomboThemeConfig = defineConfig({
  theme: {
    tokens: { colors, fonts, fontSizes, fontWeights, radii },
    semanticTokens,
    textStyles,
    keyframes,
    animationStyles,
    recipes: {
      badge: badgeRecipe,
      button: buttonRecipe,
      heading: headingRecipe,
      input: inputRecipe,
      textarea: textareaRecipe,
    },
    slotRecipes: {
      card: cardSlotRecipe,
      combobox: comboboxSlotRecipe,
      dialog: dialogSlotRecipe,
      drawer: drawerSlotRecipe,
      hoverCard: hoverCardSlotRecipe,
      menu: menuSlotRecipe,
      popover: popoverSlotRecipe,
      select: selectSlotRecipe,
      tabs: tabsSlotRecipe,
      tooltip: tooltipSlotRecipe,
    },
  },
  globalCss: typographyGlobalCss,
});

export { colors } from "./foundations/colors";
export { typographyGlobalCss } from "./foundations/global-css";
export { radii } from "./foundations/radii";
export {
  badgeRecipe,
  buttonRecipe,
  fieldBase,
  headingRecipe,
  inputRecipe,
  textareaRecipe,
} from "./foundations/recipes";
export { semanticTokens } from "./foundations/semantic-tokens";
export {
  cardSlotRecipe,
  comboboxSlotRecipe,
  dialogSlotRecipe,
  drawerSlotRecipe,
  hoverCardSlotRecipe,
  menuSlotRecipe,
  popoverSlotRecipe,
  selectSlotRecipe,
  tabsSlotRecipe,
  tooltipSlotRecipe,
} from "./foundations/slot-recipes";
export { textStyles } from "./foundations/text-styles";
export { fonts, fontSizes, fontWeights } from "./foundations/typography";
