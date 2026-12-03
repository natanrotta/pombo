import { memo } from "react";
import { Box, Flex, Theme } from "@chakra-ui/react";
import type { ColorModePreference } from "@/components/ui/color-mode";

interface ThemePreviewProps {
  preference: ColorModePreference;
}

/** A small drawing of the app in a theme: "Sistema" is light and dark split
 *  across the card. Decorative: the card says the name. */
export const ThemePreview = memo(function ThemePreview({
  preference,
}: ThemePreviewProps) {
  if (preference !== "system") return <Sketch appearance={preference} />;
  return (
    <Box position="relative">
      <Sketch appearance="light" />
      <Box
        position="absolute"
        inset="0"
        clipPath="polygon(62% 0, 100% 0, 100% 100%, 46% 100%)"
      >
        <Sketch appearance="dark" />
      </Box>
    </Box>
  );
});

function Sketch({ appearance }: { appearance: "light" | "dark" }) {
  return (
    <Theme appearance={appearance} hasBackground={false}>
      <Flex gap="1.5" p="2" h="24" borderRadius="lg" bg="bg.canvas">
        <Flex
          direction="column"
          gap="1"
          w="22%"
          px="7px"
          py="9px"
          borderRadius="sm"
          bg="bg.muted"
        >
          <Line w="70%" />
          <Line w="70%" />
          <Line w="50%" />
        </Flex>
        <Flex
          direction="column"
          gap="5px"
          flex="1"
          p="2.5"
          borderRadius="sm"
          bg="bg.surface"
        >
          <Box h="4px" w="35%" borderRadius="2xs" bg="text.primary" />
          <Line w="75%" />
          <Line w="55%" />
        </Flex>
      </Flex>
    </Theme>
  );
}

function Line({ w }: { w: string }) {
  return <Box h="3px" w={w} borderRadius="2xs" bg="border.default" />;
}
