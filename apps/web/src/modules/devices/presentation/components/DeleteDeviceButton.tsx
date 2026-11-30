import { useCallback } from "react";
import { Button, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { FiTrash2 } from "@/shared/components/icons";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useNotify } from "@/shared/hooks/useNotify";
import { useDeleteDevice } from "@/modules/devices/presentation/hooks/useDevices";
import type { DeviceRef } from "@/modules/devices/domain/entities/Device";

interface DeleteDeviceButtonProps {
  device: DeviceRef;
}

/** Deletes the open device, after a confirmation, and goes back to the list. */
export function DeleteDeviceButton({ device }: DeleteDeviceButtonProps) {
  const { t } = useTranslation("devices");
  const navigate = useNavigate();
  const { showSuccess } = useNotify();
  const deleteDevice = useDeleteDevice();
  const confirm = useConfirm();

  const handleConfirm = useCallback(() => {
    confirm.confirm(async () => {
      try {
        await deleteDevice.mutateAsync(device);
        showSuccess(t("detail.deleted"));
        // Replace: "back" must not land on the deleted device.
        navigate(ROUTE_PATHS.devices, { replace: true });
      } catch {
        // Error surfaced by the mutation's onError toast.
      }
    });
  }, [confirm, deleteDevice, device, showSuccess, t, navigate]);

  return (
    <>
      <Button
        // The recipe's destructive outline; Chakra's generated types don't know
        // custom variant names.
        variant={"dangerOutline" as "outline"}
        onClick={() => confirm.requestConfirm(device.id)}
      >
        <Icon>
          <FiTrash2 />
        </Icon>
        {t("detail.delete")}
      </Button>
      <ConfirmDialog
        isOpen={confirm.isOpen}
        onClose={confirm.cancel}
        onConfirm={handleConfirm}
        title={t("detail.deleteConfirm.title")}
        description={t(`detail.deleteConfirm.description.${device.type}`)}
        confirmLabel={t("detail.delete")}
        isDanger
        isLoading={deleteDevice.isPending}
      />
    </>
  );
}
