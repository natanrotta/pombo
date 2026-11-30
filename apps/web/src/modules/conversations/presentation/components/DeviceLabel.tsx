import { chakra, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { DeviceType } from "@pingo/shared-types";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";

interface DeviceLabelProps {
  name: string;
  type: DeviceType;
}

/** Which of the devices a conversation belongs to, and of which type. */
export function DeviceLabel({ name, type }: DeviceLabelProps) {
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
      <DeviceTypeIcon type={type} boxSize={3.5} />
      <chakra.span srOnly>{`${t("device")}: `}</chakra.span>
      <Text as="span" lineClamp={1} wordBreak="break-all">
        {name}
      </Text>
    </Flex>
  );
}
