import { Flex, Text } from "@chakra-ui/react";
import { useChangeLanguage } from "@/modules/auth";
import {
  segmentedItem,
  segmentedTrack,
} from "@/shared/components/ui/segmented";

export function LanguageSelector() {
  const { language, languages, changeLanguage } = useChangeLanguage();

  return (
    <Flex align="center" {...segmentedTrack}>
      {languages.map((lang) => {
        const isActive = language === lang.value;
        return (
          <Flex
            key={lang.value}
            as="button"
            aria-label={lang.label}
            aria-pressed={isActive}
            data-cy={`language-option-${lang.value}`}
            align="center"
            justify="center"
            gap={1.5}
            {...segmentedItem(isActive)}
            onClick={() => void changeLanguage(lang.value)}
          >
            <Text
              as="span"
              fontSize="sm"
              lineHeight="1"
              opacity={isActive ? 1 : 0.75}
            >
              {lang.flag}
            </Text>
            {lang.code}
          </Flex>
        );
      })}
    </Flex>
  );
}
