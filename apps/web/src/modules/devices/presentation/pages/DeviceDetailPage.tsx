import { useParams } from "react-router-dom";
import { DetailPageGuard } from "@/shared/components/ui/DetailPageGuard";
import { OfficialDeviceDetail } from "@/modules/devices/presentation/components/OfficialDeviceDetail";
import { WhatsAppDeviceDetail } from "@/modules/devices/presentation/components/WhatsAppDeviceDetail";
import { useDeviceDetail } from "@/modules/devices/presentation/hooks/useDevices";

/** One device. Each type has its own screen. */
export function DeviceDetailPage() {
  const { id = "" } = useParams();
  const { data: device, isLoading, error } = useDeviceDetail(id);

  return (
    <DetailPageGuard
      isLoading={isLoading}
      error={error}
      entity={device}
      skeletonVariant="two-column"
    >
      {device &&
        (device.type === "WHATSAPP_OFFICIAL" ? (
          <OfficialDeviceDetail device={device} />
        ) : (
          <WhatsAppDeviceDetail device={device} />
        ))}
    </DetailPageGuard>
  );
}
