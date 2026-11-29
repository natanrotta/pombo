import { Flex, Image, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import pomboIcon from "@assets/pombo-icon.svg";

interface BrandMarkProps {
  showName?: boolean;
}

/** The logo on a small tile, with the product name beside it when there is room. */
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
      >
        {/* Decorative: the name, or the link around it, is the label. */}
        <Image src={pomboIcon} alt="" boxSize={6} objectFit="contain" />
      </Flex>
      {showName && (
        <Text textStyle="title" color="text.primary">
          {t("platform.name")}
        </Text>
      )}
    </Flex>
  );
}
