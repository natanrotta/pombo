import { type FormEvent } from "react";
import { Box, Button, chakra, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiKey } from "@/shared/components/icons";
import { SecretField } from "@/shared/components/forms/SecretField";
import { Panel } from "@/shared/components/ui/Panel";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime } from "@/shared/utils/date";
import { ToneTile } from "@/modules/devices/presentation/components/ToneTile";
import { useUpdateInstagramToken } from "@/modules/devices/presentation/hooks/useInstagramDevices";
import { useUpdateOfficialToken } from "@/modules/devices/presentation/hooks/useOfficialDevices";
import { validateToken } from "@/modules/devices/presentation/utils/officialDeviceForm";
import type { MetaDevice } from "@/modules/devices/domain/entities/Device";

const validators = { token: validateToken };

interface DeviceCredentialsPanelProps {
  device: MetaDevice;
}

/**
 * Credenciais of a device of Meta's APIs: whether its token still works, and a
 * field to replace it. The current token never reaches the browser; the new one
 * is masked while typed and leaves the field (and the mutation cache) once
 * saved.
 */
export function DeviceCredentialsPanel({
  device,
}: DeviceCredentialsPanelProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const official = useUpdateOfficialToken(device.id);
  const instagram = useUpdateInstagramToken(device.id);
  const update = device.type === "INSTAGRAM" ? instagram : official;
  const form = useFormState<{ token: string }>({ token: "" }, validators);
  // The device is polled, so each render has a recent clock.
  const health = tokenHealth(device, Date.now());

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.validate()) return;
    update.mutate(form.formData.token.trim(), {
      onSuccess: () => {
        form.reset({ token: "" });
        showSuccess(t("credentials.saved"));
      },
      // It also holds the token. The field keeps it, to be corrected.
      onSettled: () => update.reset(),
    });
  };

  return (
    <Panel
      data-cy="device-credentials"
      icon={<ToneTile icon={FiKey} tone="info" />}
      title={t("credentials.title")}
      description={t(`credentials.scope.${device.type}`)}
      actions={
        <StatusBadge
          status={health.tone}
          label={t(`credentials.health.${health.key}`, {
            date: device.tokenExpiresAt
              ? formatDateTime(device.tokenExpiresAt)
              : "",
          })}
        />
      }
    >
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
    </Panel>
  );
}

type TokenHealth = {
  key: "invalid" | "expired" | "validUntil" | "neverExpires";
  tone: "success" | "error";
};

/** What can be said of the token: Meta refused it, it expired, or it works
 *  (until a date, or for good). */
function tokenHealth(device: MetaDevice, now: number): TokenHealth {
  if (device.status === "CREDENTIALS_INVALID") {
    return { key: "invalid", tone: "error" };
  }
  if (device.tokenExpiresAt === null) {
    return { key: "neverExpires", tone: "success" };
  }
  return Date.parse(device.tokenExpiresAt) <= now
    ? { key: "expired", tone: "error" }
    : { key: "validUntil", tone: "success" };
}
