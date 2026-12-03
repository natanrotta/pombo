import { Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { SecretField } from "@/shared/components/forms/SecretField";
import type { OfficialDeviceForm } from "@/modules/devices/presentation/utils/officialDeviceForm";

interface OfficialDeviceFieldsProps {
  formData: OfficialDeviceForm;
  /** A code of the validators, or a text of the API. */
  errors: Partial<Record<keyof OfficialDeviceForm, string>>;
  onChange: (field: keyof OfficialDeviceForm, value: string) => void;
}

/** What identifies a number in Meta's API. */
export function OfficialDeviceFields({
  formData,
  errors,
  onChange,
}: OfficialDeviceFieldsProps) {
  const { t } = useTranslation("devices");
  const errorOf = (field: keyof OfficialDeviceForm) => {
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
      <SecretField
        label={t("create.tokenLabel")}
        helperText={t("create.tokenHelper")}
        value={formData.token}
        onChange={(value) => onChange("token", value)}
        error={errorOf("token")}
      />
      <FormField
        label={t("create.businessIdLabel")}
        helperText={t("create.businessIdHelper")}
        inputMode="numeric"
        autoComplete="off"
        value={formData.businessId}
        onChange={(value) => onChange("businessId", value)}
        error={errorOf("businessId")}
      />
      <FormField
        label={t("create.phoneIdLabel")}
        helperText={t("create.phoneIdHelper")}
        inputMode="numeric"
        autoComplete="off"
        value={formData.phoneId}
        onChange={(value) => onChange("phoneId", value)}
        error={errorOf("phoneId")}
      />
    </Stack>
  );
}
