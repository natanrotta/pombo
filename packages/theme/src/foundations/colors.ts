import { defineTokens } from "@chakra-ui/react";

const neutral = {
  50: { value: "#fafafa" },
  100: { value: "#f5f5f5" },
  200: { value: "#eaeaea" },
  300: { value: "#d4d3d1" },
  400: { value: "#a3a19e" },
  500: { value: "#6b6966" },
  600: { value: "#55524e" },
  700: { value: "#3d3a37" },
  800: { value: "#292725" },
  900: { value: "#1c1a19" }, // Ink: titles and the primary action
  950: { value: "#121110" },
};

// The one palette of the interface: black, white and the grays between them.
// Semantic aliases (bg.*, text.*, border.*, status.*) live in
// `semantic-tokens.ts` and reference it via `{colors.neutral.<step>}`. Status
// hues (green, red, purple) come from Chakra's `defaultConfig`.
export const colors = defineTokens.colors({
  neutral,
  // Chakra's stock components (Code, Badge, Kbd…) paint from `gray`, which is
  // bluish by default.
  gray: neutral,
});
