import { memo, useState } from "react";
import { chakra, Icon, Input, InputGroup } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/ui/field";
import { FiEye, FiEyeOff } from "@/shared/components/icons";

interface SecretFieldProps {
  /** The visible label. Without it, `ariaLabel` names the input (a heading
   *  above already says what it is). */
  label?: string;
  ariaLabel?: string;
  value: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  helperText?: string;
  error?: string;
  /** Only shown, never typed into (a saved value the API hands back). */
  isReadOnly?: boolean;
  disabled?: boolean;
  /** `id` of the input, for a label elsewhere or a test. */
  id?: string;
}

/**
 * The secret field: a token, a webhook secret or an access key, hidden behind
 * dots in Geist Mono, with an eye that shows it. Not a password: the browser
 * must not offer to save or fill it (`autoComplete="off"`), and spelling
 * help stays off.
 */
export const SecretField = memo(function SecretField({
  label,
  ariaLabel,
  value,
  onChange,
  placeholder,
  helperText,
  error,
  isReadOnly = false,
  disabled,
  id,
}: SecretFieldProps) {
  const { t } = useTranslation("common");
  const [isVisible, setIsVisible] = useState(false);

  return (
    <Field
      invalid={Boolean(error)}
      label={label}
      errorText={error}
      helperText={error ? undefined : helperText}
      disabled={disabled}
    >
      <InputGroup
        endElement={
          <chakra.button
            type="button"
            aria-label={isVisible ? t("secret.hide") : t("secret.show")}
            aria-pressed={isVisible}
            onClick={() => setIsVisible((state) => !state)}
            disabled={disabled}
            display="grid"
            placeItems="center"
            boxSize="26px"
            me="-1.5"
            borderRadius="sm"
            color="text.muted"
            transition="background-color 150ms ease, color 150ms ease"
            _hover={{ bg: "bg.hover", color: "text.primary" }}
            _focusVisible={{
              outline: "2px solid",
              outlineColor: "border.brand",
            }}
          >
            <Icon boxSize="3.5" aria-hidden>
              {isVisible ? <FiEyeOff /> : <FiEye />}
            </Icon>
          </chakra.button>
        }
      >
        <Input
          id={id}
          aria-label={label ? undefined : ariaLabel}
          data-cy="secret-field"
          type={isVisible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange?.(event.target.value)}
          readOnly={isReadOnly}
          placeholder={placeholder}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          textStyle="mono"
          pe="9"
        />
      </InputGroup>
    </Field>
  );
});
