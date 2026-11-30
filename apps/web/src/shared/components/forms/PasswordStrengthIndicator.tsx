import { Box, HStack, Text, VStack } from "@chakra-ui/react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiCheck, FiX } from "@/shared/components/icons";

interface PasswordRule {
  key: string;
  test: (password: string) => boolean;
}

const RULES: PasswordRule[] = [
  { key: "password.rules.length", test: (p) => p.length >= 8 },
  { key: "password.rules.uppercase", test: (p) => /[A-Z]/.test(p) },
  { key: "password.rules.lowercase", test: (p) => /[a-z]/.test(p) },
  { key: "password.rules.number", test: (p) => /\d/.test(p) },
  { key: "password.rules.special", test: (p) => /[^A-Za-z0-9]/.test(p) },
];

function getStrength(password: string): number {
  if (!password) return 0;
  return RULES.filter((rule) => rule.test(password)).length;
}

// Literal token names: the token contract spec reads them from the source.
const STRENGTH_COLORS: Record<number, { bar: string; text: string }> = {
  0: { bar: "bg.active", text: "text.muted" },
  1: { bar: "status.error.solid", text: "status.error.fg" },
  2: { bar: "status.warning.solid", text: "status.warning.fg" },
  3: { bar: "status.warning.solid", text: "status.warning.fg" },
  4: { bar: "status.info.solid", text: "status.info.fg" },
  5: { bar: "status.success.solid", text: "status.success.fg" },
};

const STRENGTH_KEYS: Record<number, string> = {
  0: "",
  1: "password.strength.veryWeak",
  2: "password.strength.weak",
  3: "password.strength.fair",
  4: "password.strength.good",
  5: "password.strength.strong",
};

interface PasswordStrengthIndicatorProps {
  password: string;
}

export function PasswordStrengthIndicator({
  password,
}: PasswordStrengthIndicatorProps) {
  const { t } = useTranslation("auth");
  const strength = useMemo(() => getStrength(password), [password]);
  const color = STRENGTH_COLORS[strength];
  const strengthKey = STRENGTH_KEYS[strength];

  if (!password) return null;

  return (
    <VStack align="stretch" gap={2} mt={1}>
      <HStack gap={1}>
        {Array.from({ length: 5 }).map((_, i) => (
          <Box
            key={i}
            h="3px"
            flex={1}
            borderRadius="full"
            bg={i < strength ? color.bar : "bg.active"}
            transition="background 0.2s"
          />
        ))}
      </HStack>

      <HStack justify="space-between">
        <Text fontSize="xs" color={color.text} fontWeight="500">
          {strengthKey ? t(strengthKey) : ""}
        </Text>
      </HStack>

      <VStack align="stretch" gap={0.5}>
        {RULES.map((rule) => {
          const passed = rule.test(password);
          return (
            <HStack key={rule.key} gap={1.5}>
              <Box
                as={passed ? FiCheck : FiX}
                color={passed ? "status.success.fg" : "text.muted"}
                boxSize={3}
              />
              <Text
                fontSize="xs"
                color={passed ? "text.primary" : "text.secondary"}
              >
                {t(rule.key)}
              </Text>
            </HStack>
          );
        })}
      </VStack>
    </VStack>
  );
}
