import { Button, Flex, Stack, Text, useDisclosure } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  TemplatePicker,
  TemplatePreview,
  type FilledTemplate,
} from "@/modules/templates";

interface SandboxTemplateFieldProps {
  deviceId: string;
  value: FilledTemplate | null;
  onChange: (template: FilledTemplate) => void;
  error?: string;
}

/** The template to send, already filled in. */
export function SandboxTemplateField({
  deviceId,
  value,
  onChange,
  error,
}: SandboxTemplateFieldProps) {
  const { t } = useTranslation("sandbox");
  const picker = useDisclosure();

  return (
    <Stack gap={2} role="group" aria-label={t("type.template")}>
      <Flex align="center" justify="space-between" gap={3}>
        <Text textStyle="label" color="text.primary" wordBreak="break-all">
          {value ? value.template.name : t("type.template")}
        </Text>
        <Button
          variant="outline"
          size="xs"
          flexShrink={0}
          onClick={picker.onOpen}
        >
          {t(value ? "fields.changeTemplate" : "fields.chooseTemplate")}
        </Button>
      </Flex>
      {value && (
        <TemplatePreview
          template={value.template}
          variables={value.variables}
          fileName={value.headerMedia?.fileName}
        />
      )}
      {error && (
        <Text role="alert" fontSize="xs" color="status.error.fg">
          {error}
        </Text>
      )}
      <TemplatePicker
        deviceId={deviceId}
        isOpen={picker.open}
        onClose={picker.onClose}
        submitLabel={t("fields.useTemplate")}
        onSubmit={onChange}
      />
    </Stack>
  );
}
