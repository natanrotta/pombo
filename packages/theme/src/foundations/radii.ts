import { defineTokens } from "@chakra-ui/react";

// The prototype's corners: a tag (6), a control (8), a tile or a toast (10),
// a popover (12), a panel, a dialog or a bubble (14). `3xl` is the glass frame.
export const radii = defineTokens.radii({
  none: { value: "0" },
  "2xs": { value: "3px" },
  xs: { value: "4px" },
  sm: { value: "6px" },
  md: { value: "8px" },
  lg: { value: "10px" },
  xl: { value: "12px" },
  "2xl": { value: "14px" },
  "3xl": { value: "24px" },
  full: { value: "9999px" },
});
