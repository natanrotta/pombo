import { memo } from "react";
import { chakra, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { DEVICE_TYPES } from "@pingo/shared-types";
import { FiChevronRight } from "@/shared/components/icons";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import type { DeviceType } from "@/modules/devices/domain/entities/Device";

/** The text of a type that this server cannot register. */
const DISABLED_TEXT: Partial<Record<DeviceType, string>> = {
  WHATSAPP_OFFICIAL: "create.officialDisabled",
  INSTAGRAM: "create.instagramDisabled",
};

interface DeviceTypeOptionsProps {
  /** Whether this server has each of Meta's apps; `undefined` while it is not
   *  known. The QR type is always there. */
  enabled: Partial<Record<DeviceType, boolean | undefined>>;
  onSelect: (type: DeviceType) => void;
}

/** The first step of a new device (`.opt` rows): the channel, which never
 *  changes after it. */
export function DeviceTypeOptions({
  enabled,
  onSelect,
}: DeviceTypeOptionsProps) {
  const { t } = useTranslation("devices");

  return (
    <Stack gap="2" role="group" aria-label={t("create.chooseType")}>
      {DEVICE_TYPES.map((type) => {
        const disabledText = DISABLED_TEXT[type];
        const isEnabled = disabledText ? enabled[type] : true;
        return (
          <TypeOption
            key={type}
            type={type}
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
    </Stack>
  );
}

interface TypeOptionProps {
  type: DeviceType;
  title: string;
  description: string;
  disabled: boolean;
  onSelect: (type: DeviceType) => void;
}

const TypeOption = memo(function TypeOption({
  type,
  title,
  description,
  disabled,
  onSelect,
}: TypeOptionProps) {
  return (
    <chakra.button
      type="button"
      data-cy={`device-type-${type}`}
      disabled={disabled}
      onClick={() => onSelect(type)}
      display="flex"
      alignItems="center"
      gap="3"
      px="3.5"
      py="3"
      textAlign="start"
      bg="bg.surface"
      borderWidth="1px"
      borderColor="border.default"
      borderRadius="xl"
      cursor="pointer"
      transition="border-color 150ms ease, background-color 150ms ease"
      _hover={{ bg: "bg.muted", borderColor: "border.strong" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "2px",
      }}
      _disabled={{ cursor: "not-allowed", bg: "bg.muted", opacity: 0.7 }}
    >
      <Flex
        aria-hidden
        align="center"
        justify="center"
        boxSize="9"
        flexShrink={0}
        borderRadius="lg"
        bg="bg.muted"
        boxShadow="inset 0 0 0 1px {colors.border.subtle}"
        color={disabled ? "text.disabled" : "text.primary"}
      >
        <DeviceTypeIcon type={type} boxSize={5} />
      </Flex>
      <Stack gap="0.5" flex="1" minW={0}>
        <Text textStyle="label" color="text.primary">
          {title}
        </Text>
        <Text fontSize="xs" color="text.muted">
          {description}
        </Text>
      </Stack>
      <Icon boxSize="4" color="text.muted" aria-hidden>
        <FiChevronRight />
      </Icon>
    </chakra.button>
  );
});
