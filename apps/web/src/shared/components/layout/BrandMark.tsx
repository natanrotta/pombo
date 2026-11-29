import { Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { PingoMascot } from "@pombo/theme/mascot";

interface BrandMarkProps {
  showName?: boolean;
}

/** Pingo's face on a small tile, with the product name beside it when there is room. */
export function BrandMark({ showName = false }: BrandMarkProps) {
  const { t } = useTranslation("common");

  return (
    <Flex align="center" gap={2.5}>
      <Flex
        align="center"
        justify="center"
        boxSize={8}
        flexShrink={0}
        borderRadius="lg"
        bg="bg.elevated"
        borderWidth="1px"
        borderColor="border.subtle"
        boxShadow="shadow.control"
        overflow="hidden"
      >
        {/* Decorative: the name, or the link around it, is the label. */}
        <PingoMascot size={30} crop="face" />
      </Flex>
      {showName && (
        <Text textStyle="title" color="text.primary">
          {t("platform.name")}
        </Text>
      )}
    </Flex>
  );
}
