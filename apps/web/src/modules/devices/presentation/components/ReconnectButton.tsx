import { Button } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useMetaReconnect } from "@/modules/devices/presentation/hooks/useMetaReconnect";
import type { MetaDevice } from "@/modules/devices/domain/entities/Device";

interface ReconnectButtonProps {
  device: MetaDevice;
  variant?: "solid" | "outline";
  "data-cy"?: string;
}

/** Reconnects a device of Meta's APIs with a new login with Facebook, at any
 *  time: from the page's header, and where an alert says its access ended or
 *  is about to. Why the login cannot open, when it cannot, is said in
 *  Credenciais. */
export function ReconnectButton({
  device,
  variant = "solid",
  "data-cy": dataCy = "alert-reconnect",
}: ReconnectButtonProps) {
  const { t } = useTranslation("devices");
  const { reconnect, isReady, isBusy } = useMetaReconnect(device);
  return (
    <Button
      size="sm"
      variant={variant}
      flexShrink={0}
      onClick={() => void reconnect()}
      disabled={!isReady}
      loading={isBusy}
      data-cy={dataCy}
    >
      {t("alerts.reconnect")}
    </Button>
  );
}
