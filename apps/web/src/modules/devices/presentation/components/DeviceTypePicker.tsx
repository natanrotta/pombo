import { memo } from "react";
import { Box, chakra, Icon, SimpleGrid, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FaInstagram,
  FaWhatsapp,
  FaWhatsappOfficial,
  type IconType,
} from "@/shared/components/icons";
import type { DeviceType } from "@/modules/devices/domain/entities/Device";

const OPTIONS: { type: DeviceType; icon: IconType }[] = [
  { type: "WHATSAPP", icon: FaWhatsapp },
  { type: "WHATSAPP_OFFICIAL", icon: FaWhatsappOfficial },
  { type: "INSTAGRAM", icon: FaInstagram },
];

/** The text of a type that this server cannot register. */
const DISABLED_TEXT: Partial<Record<DeviceType, string>> = {
  WHATSAPP_OFFICIAL: "create.officialDisabled",
  INSTAGRAM: "create.instagramDisabled",
};

interface DeviceTypePickerProps {
  /** Whether this server has each of Meta's apps; `undefined` while it is not
   *  known. The unofficial type is always there. */
  enabled: Partial<Record<DeviceType, boolean | undefined>>;
  onSelect: (type: DeviceType) => void;
}

/** The first step of a new device. The type never changes after it. */
export function DeviceTypePicker({ enabled, onSelect }: DeviceTypePickerProps) {
  const { t } = useTranslation("devices");

  return (
    <SimpleGrid
      columns={{ base: 1, sm: 2 }}
      gap={3}
      role="group"
      aria-label={t("create.chooseType")}
    >
      {OPTIONS.map(({ type, icon }) => {
        const disabledText = DISABLED_TEXT[type];
        const isEnabled = disabledText ? enabled[type] : true;
        return (
          <TypeOption
            key={type}
            type={type}
            icon={icon}
            title={t(`create.type.${type}.title`)}
            description={t(
              disabledText && isEnabled === false
                ? disabledText
                : `create.type.${type}.description`,
            )}
            disabled={!isEnabled}
            onSelect={onSelect}
          />
        );
      })}
    </SimpleGrid>
  );
}

interface TypeOptionProps {
  type: DeviceType;
  icon: IconType;
  title: string;
  description: string;
  disabled: boolean;
  onSelect: (type: DeviceType) => void;
}

const TypeOption = memo(function TypeOption({
  type,
  icon: TypeGlyph,
  title,
  description,
  disabled,
  onSelect,
}: TypeOptionProps) {
  return (
    <chakra.button
      type="button"
      disabled={disabled}
      onClick={() => onSelect(type)}
      display="flex"
      flexDirection="column"
      alignItems="flex-start"
      gap={3}
      p={4}
      textAlign="left"
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.default"
      borderRadius="xl"
      cursor="pointer"
      transition="border-color 150ms ease, background-color 150ms ease"
      _hover={{ bg: "bg.hover", borderColor: "border.strong" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "2px",
      }}
      _disabled={{ cursor: "not-allowed", bg: "bg.muted" }}
    >
      <Icon
        boxSize={7}
        color={disabled ? "text.disabled" : "text.primary"}
        aria-hidden="true"
      >
        <TypeGlyph />
      </Icon>
      <Box>
        <Text
          textStyle="label"
          color={disabled ? "text.secondary" : "text.primary"}
        >
          {title}
        </Text>
        <Text textStyle="caption" color="text.muted" mt={1}>
          {description}
        </Text>
      </Box>
    </chakra.button>
  );
});
