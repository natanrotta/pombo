import { memo } from "react";
import { Box, Flex, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiAlertTriangle,
  FiCheck,
  FiClock,
  FiFileText,
  FiGrid,
  type IconType,
} from "@/shared/components/icons";
import { AppDrawer } from "@/shared/components/ui/AppDrawer";
import { ToneTile, type Tone } from "@/shared/components/ui/ToneTile";

const RULES: { key: string; icon: IconType; tone: Tone }[] = [
  { key: "window", icon: FiClock, tone: "warning" },
  { key: "approval", icon: FiCheck, tone: "info" },
  { key: "category", icon: FiGrid, tone: "success" },
  { key: "variables", icon: FiFileText, tone: "neutral" },
  { key: "quality", icon: FiAlertTriangle, tone: "error" },
];

/** Meta's own syntax, as values: i18next would read it as its own. */
const VARIABLE_TAGS = { first: "{{1}}", second: "{{2}}" };

const LIMITS = ["name", "header", "body", "footer", "buttons"] as const;

interface TemplateRulesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

/** What Meta asks of a template to approve and send it (`.rdrawer`). */
export const TemplateRulesDrawer = memo(function TemplateRulesDrawer({
  isOpen,
  onClose,
}: TemplateRulesDrawerProps) {
  const { t } = useTranslation("templates");
  return (
    <AppDrawer isOpen={isOpen} onClose={onClose} title={t("rules.title")}>
      <Stack gap="0" mx="-4.5" my="-4">
        <Text px="4.5" py="3" fontSize="sm" color="text.muted">
          {t("rules.description")}
        </Text>
        {RULES.map(({ key, icon, tone }) => (
          <Flex
            key={key}
            gap="3"
            px="4.5"
            py="2.5"
            borderTopWidth="1px"
            borderColor="border.subtle"
          >
            <ToneTile icon={icon} tone={tone} />
            <Flex direction="column" gap="0.5" minW={0} lineHeight="1.4">
              <Text fontSize="sm" fontWeight="600">
                {t(`rules.items.${key}.title`)}
              </Text>
              <Text fontSize="xs" color="text.secondary">
                {t(`rules.items.${key}.text`, VARIABLE_TAGS)}
              </Text>
            </Flex>
          </Flex>
        ))}
        <Box px="4.5" py="3" borderTopWidth="1px" borderColor="border.subtle">
          <Text textStyle="overline" color="text.muted" mb="2">
            {t("rules.limits.title")}
          </Text>
          <Box as="dl">
            {LIMITS.map((key) => (
              <Flex key={key} align="center" h="6" fontSize="sm">
                <Text as="dt" flex="1" color="text.secondary">
                  {t(`rules.limits.${key}.label`)}
                </Text>
                <Text as="dd" textStyle="mono" fontSize="xs" fontWeight="500">
                  {t(`rules.limits.${key}.value`)}
                </Text>
              </Flex>
            ))}
          </Box>
        </Box>
      </Stack>
    </AppDrawer>
  );
});
