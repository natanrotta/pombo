import { memo, useCallback, useEffect, useRef, useState } from "react";
import { chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiCheck, FiCopy } from "@/shared/components/icons";

interface CopyFieldProps {
  /** What goes to the clipboard. */
  value: string;
  /** What shows, when it differs from `value` (a masked token). */
  displayValue?: string;
  /** A small label above the field. */
  label?: string;
  /** The accessible name of the copy button ("Copiar URL do webhook"). */
  copyLabel?: string;
  /** `md` (`.cf`, 34px) for a page; `sm` (`.tcopy`, 24px) inside a row. */
  size?: "sm" | "md";
  /** Draw the value in Geist Mono (IDs, tokens, URLs). */
  isMono?: boolean;
  /** Called after a successful copy. */
  onCopied?: () => void;
}

const SIZES = {
  sm: {
    h: "6",
    ps: "2",
    pe: "1px",
    fontSize: "xs",
    radius: "7px",
    button: "5",
  },
  md: {
    h: "34px",
    ps: "2.5",
    pe: "1",
    fontSize: "xs",
    radius: "md",
    button: "26px",
  },
} as const;

const COPIED_MS = 1600;
const FAILED_MS = 4000;

/**
 * The copy field (`.cf`): a read-only value on a quiet gray box with a copy
 * button at its end. The button turns into a check for a moment, and a live
 * region says "Copiado" to a screen reader. When the clipboard refuses
 * (insecure origin, permission denied), a short line under the field says
 * so, to everyone.
 */
export const CopyField = memo(function CopyField({
  value,
  displayValue,
  label,
  copyLabel,
  size = "md",
  isMono = true,
  onCopied,
}: CopyFieldProps) {
  const { t } = useTranslation("common");
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const isCopied = state === "copied";
  const isFailed = state === "failed";
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sizing = SIZES[size];

  useEffect(() => () => clearTimeout(timer.current), []);

  const handleCopy = useCallback(async () => {
    let isDone = false;
    try {
      await navigator.clipboard.writeText(value);
      isDone = true;
    } catch {
      // Clipboard unavailable (insecure origin, old browser, denied).
    }
    setState(isDone ? "copied" : "failed");
    if (isDone) onCopied?.();
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setState("idle"),
      isDone ? COPIED_MS : FAILED_MS,
    );
  }, [value, onCopied]);

  return (
    <Flex direction="column" gap="1" minW={0}>
      {label ? (
        <Text fontSize="2xs" color="text.muted">
          {label}
        </Text>
      ) : null}
      <Flex
        data-cy="copy-field"
        align="center"
        gap="1.5"
        h={sizing.h}
        ps={sizing.ps}
        pe={sizing.pe}
        bg="bg.sunken"
        borderWidth="1px"
        borderColor="border.subtle"
        borderRadius={sizing.radius}
        minW={0}
      >
        <Text
          flex="1"
          minW={0}
          truncate
          fontSize={sizing.fontSize}
          color="text.primary"
          textStyle={isMono ? "mono" : undefined}
          title={displayValue ?? value}
        >
          {displayValue ?? value}
        </Text>
        <chakra.button
          type="button"
          onClick={handleCopy}
          aria-label={copyLabel ?? t("actions.copy")}
          display="grid"
          placeItems="center"
          boxSize={sizing.button}
          flexShrink={0}
          borderRadius="sm"
          color={isCopied ? "status.success.fg" : "text.muted"}
          transition="background-color 150ms ease, color 150ms ease"
          _hover={{
            bg: "bg.hover",
            color: isCopied ? "status.success.fg" : "text.primary",
          }}
          _focusVisible={{ outline: "2px solid", outlineColor: "border.brand" }}
        >
          <Icon boxSize="3.5" aria-hidden>
            {isCopied ? <FiCheck /> : <FiCopy />}
          </Icon>
        </chakra.button>
        <chakra.span srOnly aria-live="polite">
          {isCopied ? t("actions.copied") : ""}
        </chakra.span>
      </Flex>
      <Text
        role="status"
        data-cy="copy-field-error"
        fontSize="2xs"
        color="status.error.fg"
        // Always in the tree, so the live region is heard when it fills; it
        // takes no room while there is nothing to say.
        srOnly={!isFailed}
      >
        {isFailed ? t("actions.copyFailed") : ""}
      </Text>
    </Flex>
  );
});
