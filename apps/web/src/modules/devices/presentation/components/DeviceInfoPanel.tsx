import { useState, type FormEvent } from "react";
import { Box, Button, chakra, SimpleGrid, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { InfoRow } from "@/shared/components/ui/InfoRow";
import { Panel } from "@/shared/components/ui/Panel";
import { useNotify } from "@/shared/hooks/useNotify";
import { useRenameDevice } from "@/modules/devices/presentation/hooks/useDevices";
import { deviceInfo } from "@/modules/devices/presentation/utils/deviceInfo";
import {
  canSaveDeviceName,
  DEVICE_NAME_MAX,
  isDeviceNameTaken,
} from "@/modules/devices/presentation/utils/deviceName";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DeviceInfoPanelProps {
  device: Device;
}

/**
 * Informações: the name, which is saved with the button in the header (only
 * while it differs from the saved one, is not empty and fits), and the device's
 * data, read-only, with a copy button on the IDs people paste elsewhere.
 */
export function DeviceInfoPanel({ device }: DeviceInfoPanelProps) {
  const { t } = useTranslation("devices");
  const { t: tc } = useTranslation("common");
  const { showSuccess } = useNotify();
  const rename = useRenameDevice(device.id);
  // `null` while untouched: then the field follows the saved name.
  const [draft, setDraft] = useState<string | null>(null);
  // Another device has the name that was sent; cleared once it is edited.
  const [isTaken, setIsTaken] = useState(false);
  const value = draft ?? device.name;
  const isTooLong = value.trim().length > DEVICE_NAME_MAX;
  const canSave = canSaveDeviceName(value, device.name) && !rename.isPending;
  const formId = `device-name-${device.id}`;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    rename.mutate(value.trim(), {
      onSuccess: () => {
        setDraft(null);
        showSuccess(t("detail.nameSaved"));
      },
      onError: (error) => setIsTaken(isDeviceNameTaken(error)),
    });
  };

  const handleChange = (next: string) => {
    setDraft(next);
    setIsTaken(false);
  };

  return (
    <Panel
      icon={<DeviceTypeIcon type={device.type} boxSize={6} />}
      title={t("detail.info")}
      description={t(`list.group.${device.type}`)}
      actions={
        <Button
          type="submit"
          form={formId}
          size="xs"
          disabled={!canSave}
          loading={rename.isPending}
        >
          {tc("actions.save")}
        </Button>
      }
    >
      <Stack gap="4" p="4">
        <chakra.form id={formId} onSubmit={handleSubmit} noValidate>
          <FormField
            label={t("create.nameLabel")}
            helperText={t("create.nameHelper")}
            value={value}
            onChange={handleChange}
            error={
              isTooLong
                ? t("create.errors.nameTooLong")
                : isTaken
                  ? t("create.errors.nameTaken")
                  : undefined
            }
            autoComplete="off"
            data-cy="device-name"
          />
        </chakra.form>
        <SimpleGrid minChildWidth="220px" gap="2.5">
          {deviceInfo(device, t).map((item) => (
            <Box key={item.key} minW={0}>
              <InfoRow
                label={item.label}
                value={item.value}
                isMono={item.isMono}
                action={
                  item.copyLabel ? (
                    <CopyButton
                      size="2xs"
                      value={item.value}
                      ariaLabel={item.copyLabel}
                    />
                  ) : undefined
                }
              />
            </Box>
          ))}
        </SimpleGrid>
      </Stack>
    </Panel>
  );
}
