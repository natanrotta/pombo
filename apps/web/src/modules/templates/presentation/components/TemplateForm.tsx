import { SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { MediaUploadField, type OfficialMedia } from "@/modules/official";
import { TemplatePreview } from "@/modules/templates/presentation/components/TemplatePreview";
import {
  VARIABLE_MAX,
  variableProblem,
  type FilledTemplate,
} from "@/modules/templates/presentation/utils/fillTemplate";

interface TemplateFormProps {
  deviceId: string;
  filled: FilledTemplate;
  /** A send was tried: point out what is missing. */
  showErrors: boolean;
  onChangeVariable: (key: string, value: string) => void;
  /** Must be stable. */
  onChangeMedia: (media: OfficialMedia | null) => void;
}

/** What a template needs, next to how it will look. */
export function TemplateForm({
  deviceId,
  filled,
  showErrors,
  onChangeVariable,
  onChangeMedia,
}: TemplateFormProps) {
  const { t } = useTranslation("templates");
  const { template, variables, headerMedia } = filled;
  const errorOf = (key: string) => {
    const problem = variableProblem(variables[key]);
    if (problem === "tooLong")
      return t("picker.tooLong", { max: VARIABLE_MAX });
    return problem && showErrors ? t("picker.required") : undefined;
  };
  const hasFields =
    template.variables.length > 0 || template.headerMedia !== null;

  return (
    <SimpleGrid columns={{ base: 1, md: 2 }} gap={5} alignItems="start">
      <Stack gap={4}>
        {!hasFields && (
          <Text textStyle="body" color="text.muted">
            {t("picker.nothingToFill")}
          </Text>
        )}
        {template.headerMedia && (
          <MediaUploadField
            deviceId={deviceId}
            type={template.headerMedia}
            label={t("picker.headerFile")}
            onChange={onChangeMedia}
            error={showErrors ? t("picker.required") : undefined}
          />
        )}
        {template.variables.map(({ key, component, label, example }) => (
          <FormField
            key={key}
            label={t(`picker.variable.${component}`, { label })}
            placeholder={example ? t("picker.example", { example }) : undefined}
            value={variables[key] ?? ""}
            onChange={(value) => onChangeVariable(key, value)}
            error={errorOf(key)}
          />
        ))}
      </Stack>
      <Stack gap={2}>
        <Text textStyle="label" color="text.primary">
          {t("picker.preview")}
        </Text>
        <TemplatePreview
          template={template}
          variables={variables}
          fileName={headerMedia?.fileName}
        />
      </Stack>
    </SimpleGrid>
  );
}
