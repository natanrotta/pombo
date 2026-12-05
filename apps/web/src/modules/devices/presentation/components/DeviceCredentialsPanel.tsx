import { Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiKey } from "@/shared/components/icons";
import { Panel } from "@/shared/components/ui/Panel";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime } from "@/shared/utils/date";
import { ToneTile } from "@/shared/components/ui/ToneTile";
import { useCheckInstagramHealth } from "@/modules/devices/presentation/hooks/useInstagramDevices";
import { useMetaReconnect } from "@/modules/devices/presentation/hooks/useMetaReconnect";
import { useCheckOfficialHealth } from "@/modules/devices/presentation/hooks/useOfficialDevices";
import { isTokenExpiring } from "@/modules/devices/presentation/utils/deviceAlerts";
import type { MetaDevice } from "@/modules/devices/domain/entities/Device";

interface DeviceCredentialsPanelProps {
  device: MetaDevice;
}

/**
 * Credenciais of a device of Meta's APIs: whether its token still works (and
 * for how long), how to ask Meta now ("Verificar agora": nothing checks it by
 * the clock), and the one way to renew it: reconnecting, a new login with
 * Facebook (`useMetaReconnect`).
 */
export function DeviceCredentialsPanel({
  device,
}: DeviceCredentialsPanelProps) {
  const { t } = useTranslation("devices");
  const { showSuccess, showWarning } = useNotify();
  const isOfficial = device.type === "WHATSAPP_OFFICIAL";
  const checkOfficial = useCheckOfficialHealth(device.id);
  const checkInstagram = useCheckInstagramHealth(device.id);
  const check = isOfficial ? checkOfficial : checkInstagram;
  const reconnect = useMetaReconnect(device);
  // The device is polled, so each render has a recent clock.
  const health = tokenHealth(device, Date.now());

  const handleCheck = () => {
    check.mutate(undefined, {
      onSuccess: (checked) => {
        if (HEALTHY.has(checked.status)) showSuccess(t("credentials.checkOk"));
        else showWarning(t("credentials.checkProblem"));
      },
    });
  };

  return (
    <Panel
      data-cy="device-credentials"
      icon={<ToneTile icon={FiKey} tone="info" />}
      title={
        <Flex as="span" align="center" gap="2" wrap="wrap">
          {t("credentials.title")}
          <StatusBadge
            status={health.tone}
            label={t(`credentials.health.${health.key}`, {
              date: device.tokenExpiresAt
                ? formatDateTime(device.tokenExpiresAt)
                : "",
            })}
          />
        </Flex>
      }
      description={t(`credentials.scope.${device.type}`)}
      actions={
        <Flex gap="2" wrap="wrap" justify="flex-end">
          <Button
            variant="outline"
            size="sm"
            onClick={handleCheck}
            loading={check.isPending}
            data-cy="credentials-check"
          >
            {t("credentials.check")}
          </Button>
          <Button
            size="sm"
            onClick={() => void reconnect.reconnect()}
            disabled={!reconnect.isReady}
            loading={reconnect.isBusy}
            data-cy="credentials-relogin"
          >
            {t("credentials.relogin")}
          </Button>
        </Flex>
      }
    >
      {reconnect.problem ? (
        <Text px="4" py="3" fontSize="sm" color="status.error.fg" role="alert">
          {reconnect.problem}
        </Text>
      ) : null}
    </Panel>
  );
}

/** The states in which Meta lets the device work. */
const HEALTHY: ReadonlySet<MetaDevice["status"]> = new Set([
  "ACTIVE",
  "PENDING_WEBHOOK",
]);

type TokenHealth = {
  key: "invalid" | "expired" | "expiresSoon" | "validUntil" | "neverExpires";
  tone: "success" | "warning" | "error";
};

/** What can be said of the token: Meta refused it, it expired, it is about to
 *  (and was not renewed), or it works (until a date, or for good). */
function tokenHealth(device: MetaDevice, now: number): TokenHealth {
  if (device.status === "CREDENTIALS_INVALID") {
    return { key: "invalid", tone: "error" };
  }
  if (device.tokenExpiresAt === null) {
    return { key: "neverExpires", tone: "success" };
  }
  if (Date.parse(device.tokenExpiresAt) <= now) {
    return { key: "expired", tone: "error" };
  }
  return isTokenExpiring(device, now)
    ? { key: "expiresSoon", tone: "warning" }
    : { key: "validUntil", tone: "success" };
}
