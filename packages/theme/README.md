# @pingo/theme

The Pingo design system as a Chakra UI v3 config fragment: palettes, semantic tokens, type, radii, elevation, motion and component recipes. It says what the brand looks like and nothing about a specific app: the only `globalCss` is the typography baseline and the reduced-motion switch, and there is no color-mode wiring.

Source-only: `main` points at `src/index.ts`, so consumers compile it like their own code and there is no build step.

## Use

```ts
import { createSystem, defaultConfig, defineConfig } from "@chakra-ui/react";
import { pingoThemeConfig } from "@pingo/theme";

const appConfig = defineConfig({ globalCss: { /* app-only */ } });

export const system = createSystem(defaultConfig, pingoThemeConfig, appConfig);
```

Import the font once, at the app's entry: `import "@pingo/theme/fonts";`

`createSystem` merges left to right, so the app layers its own config over the foundations without forking them. `apps/web/src/app/theme/index.ts` is the reference consumer.

## Structure

| File | Owns |
|---|---|
| `src/foundations/colors.ts` | The `neutral` ramp (a pure gray, ink `#0A0A0A` to paper `#FAFAFA`) and its `gray` alias |
| `src/foundations/semantic-tokens.ts` | Semantic colors (`bg.*`, `text.*`, `border.*`, `status.*`, `chat.*`, `fg.*`) and the elevation scale, each with a `_light` and a `_dark` value |
| `src/foundations/typography.ts` · `text-styles.ts` · `global-css.ts` | Families (Inter, Geist Mono), type scale, weights and letter spacing · text styles · typography and reduced-motion baseline |
| `src/foundations/radii.ts` · `animations.ts` | Radii · easings, keyframes and the motion of floating layers, dialogs and drawers |
| `src/foundations/recipes.ts` | `button`, `badge` (the pill), `heading`, `input`, `textarea`, `skeleton` and the shared `fieldBase` / `FIELD_HEIGHT` |
| `src/foundations/slot-recipes.ts` | `card`, `combobox`, `dialog`, `drawer`, `hoverCard`, `menu`, `numberInput`, `popover`, `select`, `tabs`, `tooltip` |
| `src/brand/` | `PingoMascot` (`@pingo/theme/mascot`) and its gaze and quirk engines. The consumer dedupes `react`, `react-dom`, `@chakra-ui/react` and `@emotion/react` |
| `src/fonts.ts` | The self-hosted Inter (variable, optical sizing) and Geist Mono (400, 500) files (`@pingo/theme/fonts`) |
| `src/index.ts` | `pingoThemeConfig` plus the individual foundations |

## Rules

- Components use semantic tokens only; a new visual need is a new semantic token here, never a hex value in an app.
- Every semantic token has a `_light` and a `_dark` value (never `base`: Chakra's own `_light` would win). The interface is black and gray: color only marks a state (`status.*`, attention is violet, never yellow, orange or amber), draws a conversation (`chat.*`) or paints the sky (`bg.sky.*`). The main text and surface pairs reach WCAG AA. `apps/web/src/app/theme/tokenContract.spec.ts` and `typographyContract.spec.ts` fail otherwise, and also when the app references a token this package no longer defines.
- A change here changes every screen: update the DEV gallery (`/dev/styleguide`) and the visual baselines (`yarn test:e2e --update-snapshots` in `apps/web`) in the same change.
