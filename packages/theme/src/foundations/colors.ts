import { defineTokens } from "@chakra-ui/react";

// The prototype's gray: neutral, with no warm or cool cast. Light mode reads
// the low steps (surfaces, hairlines) and the high ones (ink); dark mode has
// its own literal values in `semantic-tokens.ts`.
const neutral = {
  50: { value: "#fafafa" },
  100: { value: "#f4f4f5" },
  200: { value: "#ededed" },
  300: { value: "#e2e2e2" },
  400: { value: "#a3a3a3" },
  500: { value: "#737373" },
  600: { value: "#555555" },
  700: { value: "#2a2a2a" },
  800: { value: "#1b1b1d" },
  900: { value: "#0a0a0a" }, // Ink: text and the primary action
  950: { value: "#070708" },
};

// The one palette of the interface: black, white and the grays between them.
// Semantic aliases (bg.*, text.*, border.*, status.*, chat.*) live in
// `semantic-tokens.ts` and reference it via `{colors.neutral.<step>}`. The
// state hues are literal there, never Chakra's palettes.
export const colors = defineTokens.colors({
  neutral,
  // Chakra's stock components (Code, Badge, Kbd…) paint from `gray`, which is
  // bluish by default.
  gray: neutral,
});
