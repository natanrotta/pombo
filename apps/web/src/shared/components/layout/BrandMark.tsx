import { Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { PingoMascot } from "@pingo/theme/mascot";

/** Pingo's face on a tile, at the top of the rail. */
export function BrandMark() {
  const { t } = useTranslation("common");

  return (
    <Flex
      role="img"
      aria-label={t("platform.name")}
      align="center"
      justify="center"
      boxSize={9}
      flexShrink={0}
      borderRadius="lg"
      bg="bg.surface"
      boxShadow="0 0 0 1px {colors.border.rail-strong}"
      overflow="hidden"
    >
      <PingoMascot size={34} crop="face" />
    </Flex>
  );
}
