import { useCallback } from "react";
import { Button } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useNotify } from "@/shared/hooks/useNotify";
import { useDeleteDevice } from "@/modules/devices/presentation/hooks/useDevices";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface DeleteDeviceButtonProps {
  device: Pick<Device, "id" | "type" | "name">;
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
        await deleteDevice.mutateAsync({ id: device.id, type: device.type });
        showSuccess(t("list.deleted", { name: device.name }));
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
        size="sm"
        onClick={() => confirm.requestConfirm(device.id)}
      >
        {t("detail.delete")}
      </Button>
      <ConfirmDialog
        isOpen={confirm.isOpen}
        onClose={confirm.cancel}
        onConfirm={handleConfirm}
        title={t("list.deleteConfirm.title", { name: device.name })}
        description={
          device.type === "WHATSAPP"
            ? t("list.deleteConfirm.description")
            : `${t("list.deleteConfirm.description")} ${t(`detail.deleteConfirm.keeps.${device.type}`)}`
        }
        confirmLabel={t("detail.delete")}
        isDanger
        isLoading={deleteDevice.isPending}
      />
    </>
  );
}
