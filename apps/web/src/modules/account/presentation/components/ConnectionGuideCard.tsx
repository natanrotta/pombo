import { Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { ConnectionGuide } from "@/modules/account/presentation/components/ConnectionGuide";

/** The guide, at any time. The one with the token shows up when it is created. */
export function ConnectionGuideCard() {
  const { t } = useTranslation("settings");
  return (
    <SectionCard>
      <Text as="h2" textStyle="title" color="text.primary" mb={1}>
        {t("guide.title")}
      </Text>
      <Text textStyle="caption" color="text.secondary" mb={4}>
        {t("guide.description")}
      </Text>
      <ConnectionGuide />
    </SectionCard>
  );
}
