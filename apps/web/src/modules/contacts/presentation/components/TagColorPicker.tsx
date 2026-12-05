import { memo } from "react";
import { chakra, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { TAG_COLORS, type TagColor } from "@pingo/shared-types";
import { TagDot } from "@/modules/contacts/presentation/components/TagDot";

interface TagColorPickerProps {
  value: string;
  onChange: (color: TagColor) => void;
}

/** The eight colors of a tag, one button each; the chosen one is pressed. */
export const TagColorPicker = memo(function TagColorPicker({
  value,
  onChange,
}: TagColorPickerProps) {
  const { t } = useTranslation("contacts");
  return (
    <Flex
      role="group"
      aria-label={t("tags.color")}
      gap="1"
      wrap="wrap"
      data-cy="tag-color-picker"
    >
      {TAG_COLORS.map((color) => {
        const isChosen = color === value;
        return (
          <chakra.button
            key={color}
            type="button"
            aria-label={t(`colors.${color}`)}
            aria-pressed={isChosen}
            onClick={() => onChange(color)}
            display="grid"
            placeItems="center"
            boxSize="7"
            borderRadius="md"
            borderWidth="1px"
            borderColor={isChosen ? "border.brand" : "transparent"}
            bg={isChosen ? "bg.muted" : undefined}
            transition="background-color 150ms ease, border-color 150ms ease"
            _hover={{ bg: "bg.hover" }}
            _focusVisible={{
              outline: "2px solid",
              outlineColor: "border.brand",
            }}
          >
            <TagDot color={color} size="md" />
          </chakra.button>
        );
      })}
    </Flex>
  );
});
