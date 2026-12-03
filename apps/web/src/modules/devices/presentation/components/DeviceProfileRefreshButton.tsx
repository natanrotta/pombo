import { Button, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiRefreshCw } from "@/shared/components/icons";
import { useNotify } from "@/shared/hooks/useNotify";
import { useRefreshDeviceProfile } from "@/modules/devices/presentation/hooks/useDevices";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DeviceProfileRefreshButtonProps {
  device: Pick<Device, "id" | "profile">;
}

/** "Atualizar dados do dispositivo", on every type: reads the device's own
 *  name, about and photo again, in the background. It spins until the new
 *  profile arrives. */
export function DeviceProfileRefreshButton({
  device,
}: DeviceProfileRefreshButtonProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const refresh = useRefreshDeviceProfile(device.id);
  const isRefreshing = refresh.isPending || device.profile.refreshing;

  return (
    <Button
      size="sm"
      variant="outline"
      loading={isRefreshing}
      loadingText={t("detail.profile.refreshing")}
      onClick={() =>
        refresh.mutate(undefined, {
          onSuccess: () => showSuccess(t("detail.profile.refreshStarted")),
        })
      }
      data-cy="device-profile-refresh"
    >
      <Icon>
        <FiRefreshCw />
      </Icon>
      {t("detail.profile.refresh")}
    </Button>
  );
}
