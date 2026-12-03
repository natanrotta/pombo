import { Button, Flex, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { TextAreaField } from "@/shared/components/forms/TextAreaField";
import type { IconType } from "@/shared/components/icons";
import type { InitialTemplate } from "@/modules/templates";
import type { SandboxState } from "@/modules/messaging/presentation/hooks/useSandbox";
import { SandboxFileField } from "@/modules/messaging/presentation/components/SandboxFileField";
import { SandboxTemplateField } from "@/modules/messaging/presentation/components/SandboxTemplateField";
import {
  optionsMaxOf,
  takesCaption,
  takesFile,
  takesFrame,
  type SandboxForm,
} from "@/modules/messaging/presentation/utils/sandboxForm";

/** The ready texts of the text type, under `presets` in `sandbox`. */
const PRESETS = ["greeting", "question", "formatted", "long"] as const;

interface SandboxContentFieldsProps {
  sandbox: SandboxState;
  deviceId: string;
  /** The icon of the chosen type, for its file. */
  icon: IconType;
  /** Words an error code of the form (`code` or `code:max`). */
  errorOf: (field: keyof SandboxForm) => string | undefined;
  /** The template a link chose, for its field. */
  initialTemplate?: InitialTemplate | null;
}

/** What the chosen type of message is made of. */
export function SandboxContentFields({
  sandbox,
  deviceId,
  icon,
  errorOf,
  initialTemplate = null,
}: SandboxContentFieldsProps) {
  const { t } = useTranslation("sandbox");
  const { form, file, setField } = sandbox;
  const { formData } = form;
  const { type, channel } = formData;
  const optionalLabel = (key: string) => `${t(key)} ${t("fields.optional")}`;
  const text = (field: keyof SandboxForm) => ({
    value: formData[field] as string,
    onChange: (value: string) => setField(field, value),
    error: errorOf(field),
  });

  if (type === "heart") {
    return (
      <Text fontSize="sm" color="text.secondary">
        {t("fields.heartHint")}
      </Text>
    );
  }

  if (type === "template") {
    return (
      <SandboxTemplateField
        deviceId={deviceId}
        value={formData.template}
        onChange={(template) => setField("template", template)}
        error={errorOf("template")}
        initial={initialTemplate}
      />
    );
  }

  if (type === "text") {
    const selected = PRESETS.find(
      (id) => t(`presets.texts.${id}`) === formData.text,
    );
    return (
      <Stack gap="2">
        {/* The label and the count over the ready texts, then the field. */}
        <Flex align="baseline" w="full">
          <Text
            as="span"
            flex="1"
            fontSize="sm"
            fontWeight="500"
            color="text.primary"
            aria-hidden
          >
            {t("fields.text")}
          </Text>
          <Text
            as="span"
            fontSize="xs"
            color="text.muted"
            fontVariantNumeric="tabular-nums"
          >
            {t("fields.textCount", { count: formData.text.length })}
          </Text>
        </Flex>
        <Flex gap="1" wrap="wrap" role="group" aria-label={t("presets.label")}>
          {PRESETS.map((id) => (
            <Button
              key={id}
              size="xs"
              variant={selected === id ? "solid" : "outline"}
              aria-pressed={selected === id}
              onClick={() => setField("text", t(`presets.texts.${id}`))}
            >
              {t(`presets.names.${id}`)}
            </Button>
          ))}
        </Flex>
        <TextAreaField
          aria-label={t("fields.text")}
          rows={8}
          {...text("text")}
        />
      </Stack>
    );
  }

  if (takesFile(type, channel)) {
    return (
      <Stack gap="3.5">
        <SandboxFileField
          type={type}
          channel={channel}
          icon={icon}
          file={file}
          isMissing={sandbox.isFileMissing}
        />
        {type === "document" && (
          <FormField
            label={optionalLabel("fields.fileName")}
            placeholder={t("fields.fileNamePlaceholder")}
            {...text("fileName")}
          />
        )}
        {takesCaption(type, channel) && (
          <TextAreaField
            label={optionalLabel("fields.caption")}
            placeholder={t("fields.captionPlaceholder")}
            rows={2}
            {...text("caption")}
          />
        )}
      </Stack>
    );
  }

  if (type === "location") {
    return (
      <Stack gap="3">
        <SimpleGrid columns={2} gap="3">
          <FormField
            label={t("fields.latitude")}
            placeholder="-23.5614"
            inputMode="decimal"
            {...text("latitude")}
          />
          <FormField
            label={t("fields.longitude")}
            placeholder="-46.6559"
            inputMode="decimal"
            {...text("longitude")}
          />
        </SimpleGrid>
        <FormField
          label={optionalLabel("fields.placeName")}
          {...text("placeName")}
        />
        <FormField
          label={optionalLabel("fields.address")}
          {...text("address")}
        />
      </Stack>
    );
  }

  if (type === "contacts") {
    return (
      <Stack gap="3">
        <FormField label={t("fields.contactName")} {...text("contactName")} />
        <FormField
          label={t("fields.contactPhone")}
          placeholder="5511999998888"
          inputMode="tel"
          {...text("contactPhone")}
        />
      </Stack>
    );
  }

  // Buttons, a list and a link button: a body, and what is offered with it.
  return (
    <Stack gap="3">
      {takesFrame(channel) && (
        <FormField label={optionalLabel("fields.header")} {...text("header")} />
      )}
      <TextAreaField label={t("fields.body")} rows={3} {...text("text")} />
      {takesFrame(channel) && (
        <FormField label={optionalLabel("fields.footer")} {...text("footer")} />
      )}
      {type === "list" && (
        <FormField label={t("fields.sectionTitle")} {...text("sectionTitle")} />
      )}
      {(type === "buttons" || type === "list") && (
        <TextAreaField
          label={t(type === "list" ? "fields.rows" : "fields.buttons")}
          helperText={t("fields.optionsHint", {
            max: optionsMaxOf(type, channel),
          })}
          rows={3}
          {...text("options")}
        />
      )}
      {(type === "list" || type === "cta_url") && (
        <FormField label={t("fields.buttonText")} {...text("buttonText")} />
      )}
      {type === "cta_url" && (
        <FormField
          label={t("fields.url")}
          placeholder={t("fields.urlPlaceholder")}
          inputMode="url"
          {...text("url")}
        />
      )}
    </Stack>
  );
}
