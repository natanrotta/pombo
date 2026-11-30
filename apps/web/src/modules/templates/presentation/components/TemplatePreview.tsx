import { memo } from "react";
import { Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiFileText, FiImage } from "@/shared/components/icons";
import { TemplateFooter } from "@/modules/templates/presentation/components/TemplateFooter";
import { fillText } from "@/modules/templates/presentation/utils/fillTemplate";
import type { MessageTemplate } from "@/modules/templates/domain/entities/Template";

const NOTHING_FILLED: Record<string, string> = {};

interface TemplatePreviewProps {
  template: MessageTemplate;
  variables?: Record<string, string>;
  /** The file of the header, once there is one. */
  fileName?: string;
}

/** A template as a message, with what was filled in so far. */
export const TemplatePreview = memo(function TemplatePreview({
  template,
  variables = NOTHING_FILLED,
  fileName,
}: TemplatePreviewProps) {
  const { t } = useTranslation("templates");
  const { header, headerMedia, body, footer, buttons } = template;

  return (
    <Stack
      gap={2}
      p={3}
      bg="bg.sunken"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="lg"
      data-cy="template-preview"
    >
      {headerMedia && (
        <Flex
          align="center"
          justify="center"
          gap={2}
          p={3}
          bg="bg.muted"
          borderRadius="md"
          color="text.muted"
          textStyle="caption"
        >
          <Icon aria-hidden="true" flexShrink={0}>
            {headerMedia === "image" ? <FiImage /> : <FiFileText />}
          </Icon>
          <Text truncate>{fileName ?? t(`headerMedia.${headerMedia}`)}</Text>
        </Flex>
      )}
      {header && (
        <Text textStyle="label" color="text.primary" wordBreak="break-word">
          {fillText(header, "header", variables)}
        </Text>
      )}
      <Text
        fontSize="sm"
        color="text.primary"
        whiteSpace="pre-wrap"
        wordBreak="break-word"
      >
        {fillText(body, "body", variables)}
      </Text>
      <TemplateFooter footer={footer} buttons={buttons} />
    </Stack>
  );
});
