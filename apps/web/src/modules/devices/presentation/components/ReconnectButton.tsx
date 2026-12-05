import { Button } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useMetaReconnect } from "@/modules/devices/presentation/hooks/useMetaReconnect";
import type { MetaDevice } from "@/modules/devices/domain/entities/Device";

interface ReconnectButtonProps {
  device: MetaDevice;
}

/** Reconnects a device of Meta's APIs with a new login with Facebook, right
 *  where the alert says its access ended or is about to. Why the login cannot
 *  open, when it cannot, is said in Credenciais. */
export function ReconnectButton({ device }: ReconnectButtonProps) {
  const { t } = useTranslation("devices");
  const { reconnect, isReady, isBusy } = useMetaReconnect(device);
  return (
    <Button
      size="sm"
      flexShrink={0}
      onClick={() => void reconnect()}
      disabled={!isReady}
      loading={isBusy}
      data-cy="alert-reconnect"
    >
      {t("alerts.reconnect")}
    </Button>
  );
}
