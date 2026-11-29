import { Box, type BoxProps } from "@chakra-ui/react";

// Soft clouds over a three-stop sky. Drawn in CSS: no image to download, and it
// follows the color mode through its tokens.
const SKY = [
  "radial-gradient(ellipse 34% 14% at 10% 24%, {colors.bg.sky.cloud}, transparent 72%)",
  "radial-gradient(ellipse 22% 10% at 27% 15%, {colors.bg.sky.cloud}, transparent 70%)",
  "radial-gradient(ellipse 30% 13% at 88% 11%, {colors.bg.sky.cloud}, transparent 72%)",
  "radial-gradient(ellipse 20% 9% at 70% 30%, {colors.bg.sky.cloud}, transparent 70%)",
  "radial-gradient(ellipse 60% 12% at 45% 60%, {colors.bg.sky.cloud}, transparent 75%)",
  "linear-gradient(180deg, {colors.bg.sky.high} 0%, {colors.bg.sky.mid} 58%, {colors.bg.sky.low} 100%)",
].join(", ");

/** The sky behind every glass surface. Fills its nearest positioned ancestor. */
export function SkyBackdrop(props: BoxProps) {
  return (
    <Box
      aria-hidden
      position="absolute"
      inset={0}
      pointerEvents="none"
      backgroundImage={SKY}
      {...props}
    />
  );
}
