import { memo, type ReactNode, type Ref } from "react";
import { Textarea, type TextareaProps } from "@chakra-ui/react";
import { Field } from "@/components/ui/field";

interface TextAreaFieldProps extends Omit<TextareaProps, "onChange" | "value"> {
  label?: ReactNode;
  value: string;
  error?: string;
  /** Optional helper copy rendered under the textarea when no error is present. */
  helperText?: string;
  onChange: (value: string) => void;
  /** The field itself: to focus it, or to write where its cursor is. */
  ref?: Ref<HTMLTextAreaElement>;
}

function TextAreaFieldComponent({
  label,
  value,
  error,
  helperText,
  onChange,
  ref,
  ...props
}: TextAreaFieldProps) {
  return (
    <Field
      invalid={Boolean(error)}
      label={label}
      errorText={error}
      helperText={error ? undefined : helperText}
    >
      <Textarea
        ref={ref}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...props}
      />
    </Field>
  );
}

export const TextAreaField = memo(TextAreaFieldComponent);
