import { useState, type FormEvent } from "react";
import { Box, Button, chakra, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiKey } from "@/shared/components/icons";
import { SecretField } from "@/shared/components/forms/SecretField";
import { Panel } from "@/shared/components/ui/Panel";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime } from "@/shared/utils/date";
import { ToneTile } from "@/shared/components/ui/ToneTile";
import {
  useCheckInstagramHealth,
  useUpdateInstagramToken,
} from "@/modules/devices/presentation/hooks/useInstagramDevices";
import { useMetaRelogin } from "@/modules/devices/presentation/hooks/useMetaRelogin";
import {
  useCheckOfficialHealth,
  useOfficialSetup,
  useUpdateOfficialToken,
} from "@/modules/devices/presentation/hooks/useOfficialDevices";
import { isTokenExpiring } from "@/modules/devices/presentation/utils/deviceAlerts";
import { validateToken } from "@/modules/devices/presentation/utils/officialDeviceForm";
import type { MetaDevice } from "@/modules/devices/domain/entities/Device";

const validators = { token: validateToken };

interface DeviceCredentialsPanelProps {
  device: MetaDevice;
}

/**
 * Credenciais of a device of Meta's APIs: whether its token still works (and
 * for how long), how to ask Meta now ("Verificar agora": nothing checks it by
 * the clock), and how to replace it. A number of the official API gets a new
 * one from a new login with Meta, as when it was connected; any device takes
 * one typed by hand. The current token never reaches the browser; the new one
 * is masked while typed and leaves the field (and the mutation cache) once
 * saved.
 */
export function DeviceCredentialsPanel({
  device,
}: DeviceCredentialsPanelProps) {
  const { t } = useTranslation("devices");
  const { showSuccess, showWarning } = useNotify();
  const official = useUpdateOfficialToken(device.id);
  const instagram = useUpdateInstagramToken(device.id);
  const isOfficial = device.type === "WHATSAPP_OFFICIAL";
  const update = isOfficial ? official : instagram;
  const checkOfficial = useCheckOfficialHealth(device.id);
  const checkInstagram = useCheckInstagramHealth(device.id);
  const check = isOfficial ? checkOfficial : checkInstagram;
  const setup = useOfficialSetup(isOfficial);
  const relogin = useMetaRelogin(setup.data?.login ?? null);
  const { t: tc } = useTranslation("common");
  const form = useFormState<{ token: string }>({ token: "" }, validators);
  // The field shows only once "Trocar token" is pressed.
  const [isReplacing, setIsReplacing] = useState(false);
  // The device is polled, so each render has a recent clock.
  const health = tokenHealth(device, Date.now());

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.validate()) return;
    const token = form.formData.token.trim();
    const options = {
      onSuccess: () => {
        form.reset({ token: "" });
        setIsReplacing(false);
        showSuccess(t("credentials.saved"));
      },
      // It also holds the token. The field keeps it, to be corrected.
      onSettled: () => update.reset(),
    };
    if (isOfficial) official.mutate({ token }, options);
    else instagram.mutate(token, options);
  };

  const handleCheck = () => {
    check.mutate(undefined, {
      onSuccess: (checked) => {
        if (HEALTHY.has(checked.status)) showSuccess(t("credentials.checkOk"));
        else showWarning(t("credentials.checkProblem"));
      },
    });
  };

  /** Runs in the click: Meta's window only opens from one. */
  const handleRelogin = async () => {
    const accessToken = await relogin.start();
    if (!accessToken) return;
    official.mutate(
      { accessToken },
      {
        onSuccess: () => showSuccess(t("credentials.renewed")),
        // It also holds the login.
        onSettled: () => official.reset(),
      },
    );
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
          {isOfficial && relogin.isAvailable ? (
            <Button
              size="sm"
              onClick={() => void handleRelogin()}
              disabled={!relogin.isReady || isReplacing}
              loading={relogin.isLoggingIn || official.isPending}
              data-cy="credentials-relogin"
            >
              {t("credentials.relogin")}
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (isReplacing) form.reset({ token: "" });
              setIsReplacing(!isReplacing);
            }}
            data-cy="credentials-toggle"
          >
            {isReplacing ? tc("actions.cancel") : t("credentials.save")}
          </Button>
        </Flex>
      }
    >
      {relogin.isUnavailable ? (
        <Text px="4" py="3" fontSize="sm" color="status.error.fg" role="alert">
          {t("create.signup.problem.sdkUnavailable")}
        </Text>
      ) : null}
      {isReplacing ? (
        <chakra.form onSubmit={handleSubmit} noValidate px="4" py="3.5">
          <Flex
            direction={{ base: "column", md: "row" }}
            align={{ base: "stretch", md: "flex-end" }}
            gap="2"
            maxW="640px"
          >
            <Box flex="1" minW={0}>
              <SecretField
                label={t("credentials.newToken")}
                placeholder={t("credentials.placeholder")}
                value={form.formData.token}
                onChange={(value) => form.setField("token", value)}
                error={
                  form.errors.token &&
                  t(
                    form.errors.token === "required"
                      ? "create.errors.fieldRequired"
                      : "create.errors.notAToken",
                  )
                }
              />
            </Box>
            <Button
              type="submit"
              variant="outline"
              flexShrink={0}
              disabled={!form.formData.token.trim()}
              loading={update.isPending}
            >
              {t("credentials.save")}
            </Button>
          </Flex>
        </chakra.form>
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
