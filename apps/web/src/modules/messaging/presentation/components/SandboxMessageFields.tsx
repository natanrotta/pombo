import { useCallback } from "react";
import { Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { OFFICIAL_CAPTION_MAX } from "@pingo/shared-types";
import { FormField } from "@/shared/components/forms/FormField";
import { TextAreaField } from "@/shared/components/forms/TextAreaField";
import { MediaUploadField, type OfficialMedia } from "@/modules/official";
import { SandboxTemplateField } from "@/modules/messaging/presentation/components/SandboxTemplateField";
import {
  OFFICIAL_FILE_NAME_MAX,
  isMediaType,
  officialTextMax,
  uploadsMedia,
  type SandboxForm,
} from "@/modules/messaging/presentation/utils/sandboxForm";

interface SandboxMessageFieldsProps {
  formData: SandboxForm;
  errors: Partial<Record<keyof SandboxForm, string>>;
  onChange: (
    field: keyof SandboxForm,
    value: SandboxForm[keyof SandboxForm],
  ) => void;
}

/** The content fields of the selected message type: the text for text/group
 *  sends; the template; the uploaded file or the media string, plus file name (document) and caption (not audio),
 *  for media sends. */
export function SandboxMessageFields({
  formData,
  errors,
  onChange,
}: SandboxMessageFieldsProps) {
  const { t } = useTranslation("sandbox");
  const { messageType, deviceId } = formData;
  const handleMediaChange = useCallback(
    (media: OfficialMedia | null) => onChange("media", media),
    [onChange],
  );

  if (messageType === "text" || messageType === "group") {
    return (
      <TextAreaField
        label={
          <Flex justify="space-between" align="baseline" gap={3} w="full">
            {t("fields.text")}
            <Text as="span" color="text.muted" textTransform="none" aria-hidden="true">
              {t("fields.textCount", { count: formData.text.length })}
            </Text>
          </Flex>
        }
        placeholder={t("fields.textPlaceholder")}
        value={formData.text}
        onChange={(value) => onChange("text", value)}
        error={
          errors.text === "tooLong"
            ? t("errors.tooLong", { max: officialTextMax(formData.count) })
            : errors.text && t("errors.textRequired")
        }
        rows={6}
      />
    );
  }

  if (messageType === "template") {
    return (
      <SandboxTemplateField
        // A template belongs to one account.
        key={deviceId}
        deviceId={deviceId}
        value={formData.template}
        onChange={(template) => onChange("template", template)}
        error={errors.template ? t("errors.templateRequired") : undefined}
      />
    );
  }

  if (!isMediaType(messageType)) return null;

  return (
    <>
      {uploadsMedia(formData) && messageType !== "video" ? (
        <MediaUploadField
          key={`${deviceId}:${messageType}`}
          deviceId={deviceId}
          type={messageType}
          label={t(`type.${messageType}`)}
          onChange={handleMediaChange}
          error={errors.media ? t("errors.fileRequired") : undefined}
        />
      ) : (
        <FormField
          label={t(`fields.media.${messageType}`)}
          placeholder={t("fields.mediaPlaceholder")}
          helperText={t("fields.mediaHelper")}
          value={formData.mediaUrl}
          onChange={(value) => onChange("mediaUrl", value)}
          error={errors.mediaUrl ? t("errors.mediaRequired") : undefined}
        />
      )}
      {messageType === "document" && (
        <FormField
          label={t("fields.fileName")}
          placeholder={t("fields.fileNamePlaceholder")}
          value={formData.fileName}
          onChange={(value) => onChange("fileName", value)}
          error={
            errors.fileName &&
            t("errors.tooLong", { max: OFFICIAL_FILE_NAME_MAX })
          }
        />
      )}
      {messageType !== "audio" && (
        <FormField
          label={t("fields.caption")}
          placeholder={t("fields.captionPlaceholder")}
          value={formData.caption}
          onChange={(value) => onChange("caption", value)}
          error={
            errors.caption && t("errors.tooLong", { max: OFFICIAL_CAPTION_MAX })
          }
        />
      )}
    </>
  );
}
