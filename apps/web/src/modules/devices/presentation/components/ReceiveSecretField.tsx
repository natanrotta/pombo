import { Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { useUpdateDeviceWebhooks } from "@/modules/devices/presentation/hooks/useDevices";
import type { Device } from "@/modules/devices/domain/entities/Device";

interface ReceiveSecretFieldProps {
  device: Device;
}

/** The secret of who receives the messages (an OpenBot routine, for example).
 *  It can be saved, replaced and removed, but never seen again. Saved by a
 *  click, not by autosave: half a secret must not be stored. */
export function ReceiveSecretField({ device }: ReceiveSecretFieldProps) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const updateWebhooks = useUpdateDeviceWebhooks(device.id);
  const form = useFormState<{ secret: string }>(
    { secret: "" },
    {
      secret: (value) =>
        /^whsec_[A-Za-z0-9+/]{32,}={0,2}$/.test(value.trim())
          ? null
          : "invalid",
    },
  );

  const save = (onReceiveSecret: string | null) =>
    updateWebhooks.mutate(
      { onReceiveSecret },
      {
        onSuccess: () => {
          form.reset({ secret: "" });
          updateWebhooks.reset(); // It also holds the secret.
          showSuccess(
            t(
              onReceiveSecret ? "receiveSecret.saved" : "receiveSecret.removed",
            ),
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
        {t("receiveSecret.title")}
      </Text>
      <Text textStyle="caption" color="text.muted">
        {t("receiveSecret.description")}
      </Text>
      <Flex
        direction={{ base: "column", md: "row" }}
        align={{ base: "stretch", md: "flex-start" }}
        gap={2}
      >
        <FormField
          type="password"
          autoComplete="off"
          aria-label={t("receiveSecret.title")}
          placeholder={
            device.hasReceiveSecret ? t("receiveSecret.configured") : "whsec_…"
          }
          value={form.formData.secret}
          onChange={(value) => form.setField("secret", value)}
          error={form.errors.secret ? t("receiveSecret.invalid") : undefined}
        />
        <Button
          variant="outline"
          flexShrink={0}
          disabled={!form.formData.secret}
          loading={updateWebhooks.isPending}
          onClick={handleSave}
        >
          {t("receiveSecret.save")}
        </Button>
        {device.hasReceiveSecret && (
          <Button
            variant={"dangerOutline" as "outline"}
            flexShrink={0}
            disabled={updateWebhooks.isPending}
            onClick={() => save(null)}
          >
            {t("receiveSecret.remove")}
          </Button>
        )}
      </Flex>
    </Flex>
  );
}
