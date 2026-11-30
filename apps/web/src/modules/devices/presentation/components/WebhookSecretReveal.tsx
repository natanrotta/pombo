import { Box, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { Notice } from "@/shared/components/ui/Notice";

/** The secret of a new device, which is never shown again. */
export function WebhookSecretReveal({ secret }: { secret: string }) {
  const { t } = useTranslation("devices");
  return (
    <Flex direction="column" gap={4}>
      <Notice>{t("secret.warning")}</Notice>

      <Box>
        <Text fontSize="xs" color="text.secondary" mb={1}>
          {t("secret.label")}
        </Text>
        <Flex align="center" gap={2}>
          <FormField
            aria-label={t("secret.label")}
            value={secret}
            onChange={() => undefined}
            readOnly
            fontSize="sm"
          />
          <CopyButton value={secret} ariaLabel={t("secret.copy")} />
        </Flex>
      </Box>
    </Flex>
  );
}
