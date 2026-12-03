import { useMemo, type ReactNode } from "react";
import { Box, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  useColorMode,
  type ColorModePreference,
} from "@/components/ui/color-mode";
import { SelectField } from "@/shared/components/forms/SelectField";
import { FiMonitor, FiMoon, FiSun } from "@/shared/components/icons";
import { Panel } from "@/shared/components/ui/Panel";
import {
  SegmentedControl,
  type SegmentedOption,
} from "@/shared/components/ui/SegmentedControl";
import { TEXT_SIZES, type TextSize } from "@/shared/utils/textSize";
import { useChangeLanguage } from "@/modules/auth";
import { ThemePreview } from "@/modules/settings/presentation/components/ThemePreview";
import { useTextSize } from "@/modules/settings/presentation/hooks/useTextSize";

const THEMES = [
  { value: "light", icon: FiSun },
  { value: "dark", icon: FiMoon },
  { value: "system", icon: FiMonitor },
] as const;

const SAMPLE_SIZE: Record<TextSize, string> = { sm: "sm", md: "lg", lg: "2xl" };

/**
 * Preferências: the theme (the same one the account menu switches), the text
 * size of this browser and the language of the interface and of the e-mails.
 * Each applies at once.
 */
export function PreferencesPanel() {
  const { t } = useTranslation("settings");
  const { preference, setPreference } = useColorMode();
  const { textSize, changeTextSize } = useTextSize();
  const { language, languages, changeLanguage } = useChangeLanguage();

  const themeOptions = useMemo<SegmentedOption<ColorModePreference>[]>(
    () =>
      THEMES.map(({ value, icon: ThemeIcon }) => ({
        value,
        label: t(`preferences.theme.${value}`),
        icon: (
          <Icon boxSize="3.5">
            <ThemeIcon />
          </Icon>
        ),
        preview: <ThemePreview preference={value} />,
      })),
    [t],
  );

  const sizeOptions = useMemo<SegmentedOption<TextSize>[]>(
    () =>
      TEXT_SIZES.map((size) => ({
        value: size,
        label: t(`preferences.textSize.${size}`),
        description: t(`preferences.textSize.${size}Description`),
        icon: (
          <Text
            as="span"
            w="30px"
            fontSize={SAMPLE_SIZE[size]}
            fontWeight="600"
          >
            Aa
          </Text>
        ),
      })),
    [t],
  );

  return (
    <Panel
      title={t("preferences.title")}
      description={t("preferences.description")}
    >
      <Section
        title={t("preferences.theme.title")}
        description={t("preferences.theme.description")}
      >
        <SegmentedControl
          variant="card"
          ariaLabel={t("preferences.theme.title")}
          value={preference}
          onChange={setPreference}
          options={themeOptions}
        />
      </Section>
      <Section
        title={t("preferences.textSize.title")}
        description={t("preferences.textSize.description")}
      >
        <SegmentedControl
          variant="card"
          ariaLabel={t("preferences.textSize.title")}
          value={textSize}
          onChange={changeTextSize}
          options={sizeOptions}
        />
      </Section>
      <Section
        title={t("preferences.language.title")}
        description={t("preferences.language.description")}
        isLast
      >
        <Box maxW={{ base: "full", md: "320px" }}>
          <SelectField
            aria-label={t("preferences.language.label")}
            value={language}
            onChange={(value) => void changeLanguage(value)}
            options={languages.map(({ value, label }) => ({ value, label }))}
            data-cy="settings-language"
          />
        </Box>
      </Section>
    </Panel>
  );
}

interface SectionProps {
  title: string;
  description: string;
  children: ReactNode;
  isLast?: boolean;
}

function Section({
  title,
  description,
  children,
  isLast = false,
}: SectionProps) {
  return (
    <Box
      as="section"
      px="5"
      pt="18px"
      pb="22px"
      borderBottomWidth={isLast ? 0 : "1px"}
      borderColor="border.subtle"
    >
      <Box mb="3.5">
        <Text as="h3" textStyle="sectionTitle" color="text.primary">
          {title}
        </Text>
        <Text fontSize="xs" color="text.muted" mt="0.5">
          {description}
        </Text>
      </Box>
      {children}
    </Box>
  );
}
