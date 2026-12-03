import { Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { SecretField } from "@/shared/components/forms/SecretField";
import type { InstagramDeviceForm } from "@/modules/devices/presentation/utils/instagramDeviceForm";

interface InstagramDeviceFieldsProps {
  formData: InstagramDeviceForm;
  /** A code of the validators, or a text of the API. */
  errors: Partial<Record<keyof InstagramDeviceForm, string>>;
  onChange: (field: keyof InstagramDeviceForm, value: string) => void;
}

/** What identifies a professional account in Meta's API. */
export function InstagramDeviceFields({
  formData,
  errors,
  onChange,
}: InstagramDeviceFieldsProps) {
  const { t } = useTranslation("devices");
  const errorOf = (field: keyof InstagramDeviceForm) => {
    const error = errors[field];
    switch (error) {
      case "nameTooLong":
      case "notAToken":
      case "notAnId":
        return t(`create.errors.${error}`);
      case "required":
        return t(
          field === "name"
            ? "create.errors.required"
            : "create.errors.fieldRequired",
        );
      default:
        // The answer of the API, as it came.
        return error;
    }
  };

  return (
    <Stack gap={4}>
      <FormField
        label={t("create.nameLabel")}
        placeholder={t("create.namePlaceholder")}
        helperText={t("create.nameHelper")}
        value={formData.name}
        onChange={(value) => onChange("name", value)}
        error={errorOf("name")}
        autoFocus
      />
      <FormField
        label={t("create.instagramIdLabel")}
        helperText={t("create.instagramIdHelper")}
        inputMode="numeric"
        autoComplete="off"
        value={formData.instagramId}
        onChange={(value) => onChange("instagramId", value)}
        error={errorOf("instagramId")}
      />
      <SecretField
        label={t("create.tokenLabel")}
        helperText={t("create.instagramTokenHelper")}
        value={formData.token}
        onChange={(value) => onChange("token", value)}
        error={errorOf("token")}
      />
    </Stack>
  );
}
