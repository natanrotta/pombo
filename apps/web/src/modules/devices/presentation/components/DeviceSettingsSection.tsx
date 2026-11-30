import { Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { CheckboxField } from "@/shared/components/forms/CheckboxField";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { useUpdateDeviceSettings } from "@/modules/devices/presentation/hooks/useDevices";
import type { WhatsAppDevice } from "@/modules/devices/domain/entities/Device";

interface DeviceSettingsSectionProps {
  device: WhatsAppDevice;
}

/** How much agents may do on their own with this number. */
export function DeviceSettingsSection({ device }: DeviceSettingsSectionProps) {
  const { t } = useTranslation("devices");
  const updateSettings = useUpdateDeviceSettings(device.id);

  return (
    <SectionCard>
      <Text textStyle="title" color="text.primary" mb={3}>
        {t("settings.title")}
      </Text>
      <CheckboxField
        label={t("settings.requireApproval")}
        description={t("settings.requireApprovalHelper")}
        // What was just chosen, until the answer arrives.
        checked={
          updateSettings.isPending
            ? updateSettings.variables.requireApproval
            : device.requireApproval
        }
        disabled={updateSettings.isPending}
        onChange={(requireApproval) =>
          updateSettings.mutate({ requireApproval })
        }
      />
    </SectionCard>
  );
}
