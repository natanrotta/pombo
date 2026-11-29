import { chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiSmartphone } from "@/shared/components/icons";

/** Which of the devices a conversation belongs to. */
export function DeviceLabel({ name }: { name: string }) {
  const { t } = useTranslation("conversations");
  return (
    <Flex
      as="span"
      align="center"
      gap={1}
      minW={0}
      fontSize="2xs"
      color="text.muted"
    >
      <Icon boxSize={3} flexShrink={0} aria-hidden="true">
        <FiSmartphone />
      </Icon>
      <chakra.span srOnly>{`${t("device")}: `}</chakra.span>
      <Text as="span" lineClamp={1} wordBreak="break-all">
        {name}
      </Text>
    </Flex>
  );
}
