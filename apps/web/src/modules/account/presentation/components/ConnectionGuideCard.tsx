import { useState } from "react";
import { chakra, Code, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import {
  segmentedItem,
  segmentedTrack,
} from "@/shared/components/ui/segmented";
import { resolveApiUrl } from "@/modules/account/presentation/utils/apiUrl";
import {
  GUIDE_CLIENTS,
  guideSnippet,
  type GuideClient,
} from "@/modules/account/presentation/utils/connectionGuides";

/** How to connect an agent to Pingo, per client. */
export function ConnectionGuideCard() {
  const { t } = useTranslation("settings");
  const [client, setClient] = useState<GuideClient>("claudeCode");
  const snippet = guideSnippet(client, resolveApiUrl());

  return (
    <SectionCard variant="sunken">
      <Text as="h2" textStyle="title" color="text.primary" mb={1}>
        {t("guide.title")}
      </Text>
      <Text textStyle="caption" color="text.secondary" mb={3}>
        {t("guide.description")}
      </Text>

      <Flex
        {...segmentedTrack}
        w="fit-content"
        maxW="full"
        overflowX="auto"
        mb={4}
      >
        {GUIDE_CLIENTS.map(({ id, name }) => (
          <chakra.button
            key={id}
            type="button"
            aria-pressed={client === id}
            onClick={() => setClient(id)}
            px={3}
            fontSize="sm"
            fontWeight="500"
            whiteSpace="nowrap"
            {...segmentedItem(client === id)}
          >
            {name}
          </chakra.button>
        ))}
      </Flex>

      <Text fontSize="sm" color="text.primary" mb={3} whiteSpace="pre-line">
        {t(`guide.${client}`)}
      </Text>
      <Flex align="center" gap={2}>
        <Code
          fontSize="xs"
          px={3}
          py={2}
          borderRadius="md"
          flex="1"
          minW={0}
          whiteSpace="pre-wrap"
          wordBreak="break-word"
        >
          {snippet}
        </Code>
        <CopyButton value={snippet} ariaLabel={t("guide.copy")} />
      </Flex>
      <Text textStyle="caption" color="text.muted" mt={3}>
        {t("guide.safety")}
      </Text>
    </SectionCard>
  );
}
