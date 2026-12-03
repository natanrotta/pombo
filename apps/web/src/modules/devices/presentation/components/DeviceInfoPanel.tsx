import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Box, Button, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiImage } from "@/shared/components/icons";
import { FormField } from "@/shared/components/forms/FormField";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { Panel } from "@/shared/components/ui/Panel";
import { useNotify } from "@/shared/hooks/useNotify";
import { DeviceAvatar } from "@/modules/devices/presentation/components/DeviceAvatar";
import { DeviceDetailRows } from "@/modules/devices/presentation/components/DeviceDetailRows";
import {
  useRenameDevice,
  useUploadDeviceAvatar,
} from "@/modules/devices/presentation/hooks/useDevices";
import { deviceInfo } from "@/modules/devices/presentation/utils/deviceInfo";
import {
  canSaveDeviceName,
  DEVICE_NAME_MAX,
  isDeviceNameTaken,
} from "@/modules/devices/presentation/utils/deviceName";
import type { Device } from "@/modules/devices/domain/entities/Device";

/** What "Enviar imagem" takes; the API checks the same. */
const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"];
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

interface DeviceInfoPanelProps {
  device: Device;
}

/**
 * Identificação: the device's photo (with "Enviar imagem"), its name, saved by
 * the button beside the field (only while it differs from the saved one, is
 * not empty and fits), and who it is on the channel (the number, the user).
 */
export function DeviceInfoPanel({ device }: DeviceInfoPanelProps) {
  const { t } = useTranslation("devices");
  const rows = deviceInfo(device, t).filter(
    (item) => item.group === "identity",
  );

  return (
    <Panel
      icon={<DeviceTypeIcon type={device.type} boxSize={8} />}
      title={t("detail.identity")}
      description={t(`list.group.${device.type}`)}
      data-cy="device-identity"
    >
      <DeviceImageRow device={device} />
      <DeviceNameForm device={device} />
      {rows.length > 0 ? (
        <Box borderTopWidth="1px" borderColor="border.subtle">
          <DeviceDetailRows rows={rows} />
        </Box>
      ) : null}
    </Panel>
  );
}

function DeviceImageRow({ device }: DeviceInfoPanelProps) {
  const { t } = useTranslation("devices");
  const { showSuccess, showError } = useNotify();
  const upload = useUploadDeviceAvatar(device.id);
  const input = useRef<HTMLInputElement>(null);

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // The same file can be picked again after an error.
    event.target.value = "";
    if (!file) return;
    if (!AVATAR_TYPES.includes(file.type) || file.size > AVATAR_MAX_BYTES) {
      showError(null, t("detail.image.invalid"));
      return;
    }
    upload.mutate(file, {
      onSuccess: () => showSuccess(t("detail.image.saved")),
    });
  };

  return (
    <Flex
      align="center"
      gap="4"
      px="4"
      py="4"
      wrap={{ base: "wrap", sm: "nowrap" }}
      borderBottomWidth="1px"
      borderColor="border.subtle"
    >
      <DeviceAvatar
        device={device}
        size="xl"
        badge={
          <Flex
            align="center"
            justify="center"
            boxSize="6"
            borderRadius="full"
            bg="bg.ink"
            color="text.onInk"
            boxShadow="0 0 0 2px {colors.bg.surface}"
          >
            <Icon boxSize="3">
              <FiImage />
            </Icon>
          </Flex>
        }
      />
      <Box flex="1" minW="180px" lineHeight="1.4">
        <Text fontSize="sm" fontWeight="600" color="text.primary">
          {t("detail.image.title")}
        </Text>
        <Text fontSize="xs" color="text.muted">
          {t("detail.image.hint")}
        </Text>
      </Box>
      <chakra.input
        ref={input}
        type="file"
        accept={AVATAR_TYPES.join(",")}
        display="none"
        onChange={handleFile}
        data-cy="device-image-input"
      />
      <Button
        variant="outline"
        size="sm"
        loading={upload.isPending}
        onClick={() => input.current?.click()}
        data-cy="device-image-upload"
      >
        {t("detail.image.upload")}
      </Button>
    </Flex>
  );
}

function DeviceNameForm({ device }: DeviceInfoPanelProps) {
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

  return (
    <chakra.form onSubmit={handleSubmit} noValidate px="4" py="4">
      <Flex align="flex-start" gap="2" maxW="640px">
        <Box flex="1" minW={0}>
          <FormField
            label={t("create.nameLabel")}
            helperText={t("create.nameHelper")}
            value={value}
            onChange={(next) => {
              setDraft(next);
              setIsTaken(false);
            }}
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
        </Box>
        {/* Lined up with the input, under the label. */}
        <Button
          type="submit"
          mt="26px"
          flexShrink={0}
          disabled={!canSave}
          loading={rename.isPending}
        >
          {tc("actions.save")}
        </Button>
      </Flex>
    </chakra.form>
  );
}
