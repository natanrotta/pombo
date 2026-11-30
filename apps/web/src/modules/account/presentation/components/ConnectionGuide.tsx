import { useState } from "react";
import { chakra, Code, Flex, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { Notice } from "@/shared/components/ui/Notice";
import { resolveApiUrl } from "@/modules/account/presentation/utils/apiUrl";
import {
  GUIDE_CLIENTS,
  guideSteps,
  isLocalUrl,
  type GuideClient,
  type GuideField,
} from "@/modules/account/presentation/utils/connectionGuides";

/** One value and its own copy button. */
function GuideValue({ field }: { field: GuideField }) {
  const { t } = useTranslation("settings");
  const label = t(`guide.fields.${field.id}`);
  return (
    <Stack gap={1}>
      <Text textStyle="caption" color="text.muted">
        {label}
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
          overflowWrap="anywhere"
        >
          {field.value}
        </Code>
        <CopyButton
          value={field.value}
          ariaLabel={t("guide.copy", { field: label })}
        />
      </Flex>
    </Stack>
  );
}

interface ConnectionGuideProps {
  /** The new token. Without it, the values show where to put one. */
  token?: string;
}

/** Choose the app, then follow its steps, one value at a time. */
export function ConnectionGuide({ token }: ConnectionGuideProps) {
  const { t } = useTranslation("settings");
  const [client, setClient] = useState<GuideClient>("openbot");
  const apiUrl = resolveApiUrl();

  return (
    <Stack gap={4}>
      <SimpleGrid
        columns={{ base: 1, sm: 2 }}
        gap={2}
        role="group"
        aria-label={t("guide.choose")}
      >
        {GUIDE_CLIENTS.map(({ id, name }) => {
          const isSelected = client === id;
          return (
            <chakra.button
              key={id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setClient(id)}
              textAlign="left"
              px={3}
              py={2.5}
              borderWidth="1px"
              borderRadius="lg"
              cursor="pointer"
              borderColor={isSelected ? "text.primary" : "border.subtle"}
              bg={isSelected ? "bg.hover" : "bg.surface"}
              transition="background-color 150ms ease, border-color 150ms ease"
              _hover={{ bg: "bg.hover" }}
              _focusVisible={{
                outline: "2px solid",
                outlineColor: "border.focus",
                outlineOffset: "1px",
              }}
            >
              <Text textStyle="label" color="text.primary">
                {name}
              </Text>
              <Text textStyle="caption" color="text.muted">
                {t(`guide.apps.${id}`)}
              </Text>
            </chakra.button>
          );
        })}
      </SimpleGrid>

      {isLocalUrl(apiUrl) && (
        <Notice tone="info" title={t("guide.local.title")}>
          {t("guide.local.description")}
        </Notice>
      )}

      <Stack as="ol" listStyleType="none" gap={4} aria-live="polite">
        {guideSteps(client, apiUrl, token).map((step, index) => (
          <Flex as="li" key={`${client}-${step.id}`} gap={3}>
            <Flex
              aria-hidden="true"
              align="center"
              justify="center"
              boxSize={6}
              flexShrink={0}
              borderRadius="full"
              bg="text.primary"
              color="bg.surface"
              fontSize="xs"
              fontWeight="600"
            >
              {index + 1}
            </Flex>
            <Stack gap={2.5} flex="1" minW={0} pt={0.5}>
              <Text fontSize="sm" color="text.primary">
                {t(`guide.steps.${client}.${step.id}`)}
              </Text>
              {step.fields.map((field) => (
                <GuideValue key={field.id} field={field} />
              ))}
            </Stack>
          </Flex>
        ))}
      </Stack>

      {(client === "openbot" || client === "n8n") && (
        <chakra.details
          borderWidth="1px"
          borderColor="border.subtle"
          borderRadius="lg"
          px={3}
          py={2.5}
        >
          <chakra.summary
            cursor="pointer"
            fontSize="sm"
            fontWeight="500"
            color="text.primary"
          >
            {t("guide.wake.title")}
          </chakra.summary>
          <Text
            mt={2}
            fontSize="sm"
            color="text.secondary"
            whiteSpace="pre-line"
          >
            {t(`guide.wake.${client}`)}
          </Text>
        </chakra.details>
      )}

      <Text textStyle="caption" color="text.muted">
        {t("guide.safety")}
      </Text>
    </Stack>
  );
}
