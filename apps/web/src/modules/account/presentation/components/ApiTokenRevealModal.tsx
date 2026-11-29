import { Box, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/shared/components/ui/AppModal";
import { Notice } from "@/shared/components/ui/Notice";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { ConnectionGuide } from "@/modules/account/presentation/components/ConnectionGuide";
import { FormField } from "@/shared/components/forms/FormField";

interface ApiTokenRevealModalProps {
  /** The clear token, or `null` when there is nothing to reveal. */
  token: string | null;
  onClose: () => void;
}

/** Shows a new token, the only time it is visible, and how to use it. */
export function ApiTokenRevealModal({
  token,
  onClose,
}: ApiTokenRevealModalProps) {
  const { t } = useTranslation("settings");

  return (
    <AppModal
      isOpen={token !== null}
      onClose={onClose}
      title={t("apiToken.reveal.title")}
      primaryActionLabel={t("apiToken.reveal.done")}
      onPrimaryAction={onClose}
      size="lg"
      scrollBehavior="inside"
    >
      <Flex direction="column" gap={4}>
        <Notice>{t("apiToken.reveal.warning")}</Notice>
        <Box>
          <Text fontSize="xs" color="text.secondary" mb={1}>
            {t("apiToken.reveal.label")}
          </Text>
          <Flex align="center" gap={2}>
            <FormField
              aria-label={t("apiToken.reveal.label")}
              value={token ?? ""}
              onChange={() => undefined}
              readOnly
              fontSize="sm"
            />
            <CopyButton
              value={token ?? ""}
              ariaLabel={t("apiToken.reveal.copy")}
            />
          </Flex>
        </Box>
        <Box>
          <Text as="h3" textStyle="title" color="text.primary" mb={3}>
            {t("guide.choose")}
          </Text>
          <ConnectionGuide token={token ?? undefined} />
        </Box>
      </Flex>
    </AppModal>
  );
}
