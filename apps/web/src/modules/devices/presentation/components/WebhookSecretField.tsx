import { type FormEvent } from "react";
import { Box, Button, chakra, Flex, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiKey } from "@/shared/components/icons";
import { SecretField } from "@/shared/components/forms/SecretField";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { ToneTile } from "@/modules/devices/presentation/components/ToneTile";
import { useUpdateDeviceWebhooks } from "@/modules/devices/presentation/hooks/useDevices";
import type { UpdateDeviceWebhooksInput } from "@/modules/devices/domain/entities/Device";

/** Stands for a saved secret. The real one never reaches the browser. */
const SAVED_SECRET_MASK = `whsec_${"•".repeat(24)}`;

const validators = {
  secret: (value: string) =>
    /^whsec_[A-Za-z0-9+/]{32,}={0,2}$/.test(value.trim()) ? null : "invalid",
};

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

/**
 * The secret of who receives a webhook (an OpenBot routine, for example), the
 * last row of its panel. Once saved, it is never seen again: the API does not
 * return it, so there is nothing to show or copy, only to remove (and paste
 * another). Saved by a click, never by autosave: half a secret must not be
 * stored.
 */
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
  const form = useFormState<{ secret: string }>({ secret: "" }, validators);

  const save = (secret: string | null) =>
    updateWebhooks.mutate(
      { [field]: secret },
      {
        onSuccess: () => {
          form.reset({ secret: "" });
          showSuccess(
            t(secret ? "receiveSecret.saved" : "receiveSecret.removed"),
          );
        },
        // It also holds the secret.
        onSettled: () => updateWebhooks.reset(),
      },
    );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (form.validate()) save(form.formData.secret.trim());
  };

  return (
    <Box
      px="4"
      pt="3.5"
      pb="4"
      borderTopWidth="1px"
      borderColor="border.subtle"
    >
      <Flex align="center" gap="2.5" mb="2.5">
        <ToneTile icon={FiKey} tone="warning" />
        <Stack gap="0.5" minW={0}>
          <Text as="h3" textStyle="label" color="text.primary">
            {title}
          </Text>
          <Text fontSize="xs" color="text.muted">
            {description}
          </Text>
        </Stack>
      </Flex>
      {isConfigured ? (
        <Stack gap="1.5" maxW="720px">
          <Flex gap="2" align="center">
            <Flex
              role="group"
              aria-label={title}
              flex="1"
              minW={0}
              h="8"
              align="center"
              gap="2"
              ps="2.5"
              pe="1"
              bg="bg.sunken"
              borderWidth="1px"
              borderColor="border.subtle"
              borderRadius="md"
            >
              <Text
                flex="1"
                minW={0}
                truncate
                fontSize="xs"
                textStyle="mono"
                color="text.secondary"
              >
                {SAVED_SECRET_MASK}
              </Text>
              <StatusBadge
                status="success"
                label={t("receiveSecret.savedBadge")}
                hideDot
              />
            </Flex>
            <Button
              variant={"dangerOutline" as "outline"}
              size="sm"
              flexShrink={0}
              loading={updateWebhooks.isPending}
              onClick={() => save(null)}
            >
              {t("receiveSecret.remove")}
            </Button>
          </Flex>
          <Text fontSize="xs" color="text.muted">
            {t("receiveSecret.configured")}
          </Text>
        </Stack>
      ) : (
        <chakra.form onSubmit={handleSubmit} noValidate>
          <Flex
            direction={{ base: "column", md: "row" }}
            align={{ base: "stretch", md: "flex-start" }}
            gap="2"
            maxW="720px"
          >
            <Box flex="1" minW={0}>
              <SecretField
                ariaLabel={title}
                placeholder="whsec_…"
                value={form.formData.secret}
                onChange={(value) => form.setField("secret", value)}
                error={
                  form.errors.secret ? t("receiveSecret.invalid") : undefined
                }
              />
            </Box>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              flexShrink={0}
              disabled={!form.formData.secret.trim()}
              loading={updateWebhooks.isPending}
            >
              {t("receiveSecret.save")}
            </Button>
          </Flex>
        </chakra.form>
      )}
    </Box>
  );
}
