import { Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { useUpdateDeviceWebhooks } from "@/modules/devices/presentation/hooks/useDevices";
import type { UpdateDeviceWebhooksInput } from "@/modules/devices/domain/entities/Device";

/** Stands for a saved secret. The real one never reaches the browser. */
const SAVED_SECRET_MASK = `whsec_${"•".repeat(24)}`;

interface WebhookSecretFieldProps {
  deviceId: string;
  field: keyof Pick<
    UpdateDeviceWebhooksInput,
    "onReceiveSecret" | "onWaitingSecret"
  >;
  isConfigured: boolean;
  title: string;
  description: string;
}

/** The secret of who receives a webhook (an OpenBot routine, for example).
 *  Once saved, it is never seen again and can only be removed (remove it
 *  to save another). Saved by a click, not by autosave: half a secret must
 *  not be stored. */
export function WebhookSecretField({
  deviceId,
  field,
  isConfigured,
  title,
  description,
}: WebhookSecretFieldProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const updateWebhooks = useUpdateDeviceWebhooks(deviceId);
  const form = useFormState<{ secret: string }>(
    { secret: "" },
    {
      secret: (value) =>
        /^whsec_[A-Za-z0-9+/]{32,}={0,2}$/.test(value.trim())
          ? null
          : "invalid",
    },
  );

  const save = (secret: string | null) =>
    updateWebhooks.mutate(
      { [field]: secret },
      {
        onSuccess: () => {
          form.reset({ secret: "" });
          updateWebhooks.reset(); // It also holds the secret.
          showSuccess(
            t(secret ? "receiveSecret.saved" : "receiveSecret.removed"),
          );
        },
      },
    );

  const handleSave = () => {
    if (form.validate()) save(form.formData.secret.trim());
  };

  return (
    <Flex
      direction="column"
      gap={2}
      mt={5}
      pt={4}
      borderTopWidth="1px"
      borderColor="border.subtle"
    >
      <Text textStyle="label" color="text.primary">
        {title}
      </Text>
      <Text textStyle="caption" color="text.muted">
        {description}
      </Text>
      <Flex
        direction={{ base: "column", md: "row" }}
        align={{ base: "stretch", md: "flex-start" }}
        gap={2}
      >
        {isConfigured ? (
          <>
            <FormField
              key="saved"
              disabled
              aria-label={title}
              value={SAVED_SECRET_MASK}
              onChange={() => {}}
              helperText={t("receiveSecret.configured")}
            />
            <Button
              key="remove"
              variant={"dangerOutline" as "outline"}
              flexShrink={0}
              loading={updateWebhooks.isPending}
              onClick={() => save(null)}
            >
              {t("receiveSecret.remove")}
            </Button>
          </>
        ) : (
          <>
            <FormField
              key="new"
              type="password"
              autoComplete="off"
              aria-label={title}
              placeholder="whsec_…"
              value={form.formData.secret}
              onChange={(value) => form.setField("secret", value)}
              error={
                form.errors.secret ? t("receiveSecret.invalid") : undefined
              }
            />
            <Button
              key="save"
              variant="outline"
              flexShrink={0}
              disabled={!form.formData.secret}
              loading={updateWebhooks.isPending}
              onClick={handleSave}
            >
              {t("receiveSecret.save")}
            </Button>
          </>
        )}
      </Flex>
    </Flex>
  );
}
