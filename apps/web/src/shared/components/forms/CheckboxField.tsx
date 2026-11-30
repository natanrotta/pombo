import { memo, type ReactNode } from "react";
import { Stack, Text } from "@chakra-ui/react";
import { Checkbox } from "@/components/ui/checkbox";

interface CheckboxFieldProps {
  label: ReactNode;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** One yes/no option, with an optional line that explains it. */
export const CheckboxField = memo(function CheckboxField({
  label,
  description,
  checked,
  onChange,
  disabled,
}: CheckboxFieldProps) {
  return (
    <Checkbox
      colorPalette="brand"
      alignItems="flex-start"
      checked={checked}
      disabled={disabled}
      onCheckedChange={(details) => onChange(details.checked === true)}
    >
      <Stack as="span" gap={0.5}>
        <Text as="span" textStyle="label" color="text.primary">
          {label}
        </Text>
        {description && (
          <Text as="span" textStyle="caption" color="text.muted">
            {description}
          </Text>
        )}
      </Stack>
    </Checkbox>
  );
});
