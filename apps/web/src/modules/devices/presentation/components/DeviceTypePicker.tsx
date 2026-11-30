import { memo } from "react";
import { Box, chakra, Icon, SimpleGrid, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FaWhatsapp,
  FaWhatsappOfficial,
  type IconType,
} from "@/shared/components/icons";
import type { DeviceType } from "@/modules/devices/domain/entities/Device";

const OPTIONS: { type: DeviceType; icon: IconType }[] = [
  { type: "WHATSAPP", icon: FaWhatsapp },
  { type: "WHATSAPP_OFFICIAL", icon: FaWhatsappOfficial },
];

interface DeviceTypePickerProps {
  /** Whether this server has a Meta app; `undefined` while it is not known. */
  isOfficialEnabled: boolean | undefined;
  onSelect: (type: DeviceType) => void;
}

/** The first step of a new device. The type never changes after it. */
export function DeviceTypePicker({
  isOfficialEnabled,
  onSelect,
}: DeviceTypePickerProps) {
  const { t } = useTranslation("devices");

  return (
    <SimpleGrid
      columns={{ base: 1, sm: 2 }}
      gap={3}
      role="group"
      aria-label={t("create.chooseType")}
    >
      {OPTIONS.map(({ type, icon }) => {
        const isOfficial = type === "WHATSAPP_OFFICIAL";
        return (
          <TypeOption
            key={type}
            type={type}
            icon={icon}
            title={t(`create.type.${type}.title`)}
            description={t(
              isOfficial && isOfficialEnabled === false
                ? "create.officialDisabled"
                : `create.type.${type}.description`,
            )}
            disabled={isOfficial && !isOfficialEnabled}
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
