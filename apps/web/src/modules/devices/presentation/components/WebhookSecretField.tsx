import { useState, type FormEvent } from "react";
import { Box, Button, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiKey } from "@/shared/components/icons";
import { SecretField } from "@/shared/components/forms/SecretField";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { useUpdateDeviceWebhooks } from "@/modules/devices/presentation/hooks/useDevices";
import type { UpdateDeviceWebhooksInput } from "@/modules/devices/domain/entities/Device";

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
 * Assinatura (opcional): the secret of who receives a webhook (Standard
 * Webhooks), the gray footer of its panel. "Configurar" opens the field. Once saved, it is never seen again: the API does not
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
  const { t: tc } = useTranslation("common");
  const form = useFormState<{ secret: string }>({ secret: "" }, validators);
  // The field shows only once "Configurar" is pressed.
  const [isOpen, setIsOpen] = useState(false);

  const save = (secret: string | null) =>
    updateWebhooks.mutate(
      { [field]: secret },
      {
        onSuccess: () => {
          form.reset({ secret: "" });
          setIsOpen(false);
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

  const closeForm = () => {
    form.reset({ secret: "" });
    setIsOpen(false);
  };

  return (
    <Box
      px="4"
      py="2.5"
      bg="bg.sunken"
      borderTopWidth="1px"
      borderColor="border.subtle"
      data-cy={`webhook-secret-${field}`}
    >
      <Flex align="center" gap="2.5" minH="9">
        <Icon boxSize="3.5" color="text.muted" aria-hidden>
          <FiKey />
        </Icon>
        <Text
          as="h3"
          flex="1"
          minW={0}
          fontSize="sm"
          color="text.primary"
          title={description}
        >
          {t("webhooks.signature.title")}{" "}
          <Text as="span" color="text.muted">
            {t("webhooks.signature.optional")}
          </Text>
        </Text>
        <Text
          fontSize="sm"
          color={isConfigured ? "status.success.fg" : "text.muted"}
        >
          {t(isConfigured ? "webhooks.signature.on" : "webhooks.signature.off")}
        </Text>
        {isConfigured ? (
          <Button
            variant="ghost"
            size="sm"
            loading={updateWebhooks.isPending}
            onClick={() => save(null)}
            aria-label={`${t("webhooks.signature.remove")} · ${title}`}
          >
            {t("webhooks.signature.remove")}
          </Button>
        ) : isOpen ? null : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsOpen(true)}
            aria-label={`${t("webhooks.signature.configure")} · ${title}`}
          >
            {t("webhooks.signature.configure")}
          </Button>
        )}
      </Flex>
      {!isConfigured && isOpen ? (
        <chakra.form onSubmit={handleSubmit} noValidate pt="1.5" pb="2">
          <Text fontSize="xs" color="text.muted" mb="2" maxW="720px">
            {description}
          </Text>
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
              size="sm"
              flexShrink={0}
              disabled={!form.formData.secret.trim()}
              loading={updateWebhooks.isPending}
            >
              {t("receiveSecret.save")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              flexShrink={0}
              onClick={closeForm}
            >
              {tc("actions.cancel")}
            </Button>
          </Flex>
        </chakra.form>
      ) : null}
    </Box>
  );
}
