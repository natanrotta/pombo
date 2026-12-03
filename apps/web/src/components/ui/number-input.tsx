import { NumberInput as ChakraNumberInput } from "@chakra-ui/react";
import * as React from "react";
import { FIELD_HEIGHT, fieldBase } from "@pingo/theme";

export interface NumberInputProps extends ChakraNumberInput.RootProps {}

export const NumberInputRoot = React.forwardRef<
  HTMLDivElement,
  NumberInputProps
>(function NumberInputRoot(props, ref) {
  const { children, ...rest } = props;
  return (
    <ChakraNumberInput.Root ref={ref} variant="outline" width="full" {...rest}>
      {children}
      {/* The stepper column (`.stepper`): its look is the theme's
          `numberInput` slot recipe. */}
      <ChakraNumberInput.Control>
        <ChakraNumberInput.IncrementTrigger _active={{ bg: "bg.active" }} />
        <ChakraNumberInput.DecrementTrigger _active={{ bg: "bg.active" }} />
      </ChakraNumberInput.Control>
    </ChakraNumberInput.Root>
  );
});

// Same story as `NativeSelectField`: NumberInput is a slot recipe, so the
// `input` recipe does not reach its field. `rest` stays last so call sites can
// still override.
export const NumberInputField = React.forwardRef<
  HTMLInputElement,
  ChakraNumberInput.InputProps
>(function NumberInputField(props, ref) {
  return (
    <ChakraNumberInput.Input
      ref={ref}
      {...fieldBase}
      h={FIELD_HEIGHT}
      pe="9"
      focusVisibleRing="none"
      {...props}
    />
  );
});

export const NumberInputLabel = ChakraNumberInput.Label;
