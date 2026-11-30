import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { PasswordField } from "@/shared/components/forms/PasswordField";
import { SectionCard } from "@/shared/components/ui/SectionCard";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { useUpdateOfficialToken } from "@/modules/devices/presentation/hooks/useOfficialDevices";
import { validateToken } from "@/modules/devices/presentation/utils/officialDeviceForm";

const validators = { token: validateToken };

/** Replaces Meta's token. The current one never reaches the browser, and the
 *  new one leaves it as soon as it is saved. */
export function OfficialTokenSection({ deviceId }: { deviceId: string }) {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const { mutate, reset, isPending } = useUpdateOfficialToken(deviceId);
  const form = useFormState<{ token: string }>({ token: "" }, validators);

  const handleSave = () => {
    if (!form.validate()) return;
    mutate(form.formData.token.trim(), {
      onSuccess: () => {
        form.reset({ token: "" });
        showSuccess(t("credentials.saved"));
      },
      // It also holds the token. The field keeps it, to be corrected.
      onSettled: () => reset(),
    });
  };

  return (
    <SectionCard data-cy="official-token">
      <Text textStyle="title" color="text.primary" mb={1}>
        {t("credentials.title")}
      </Text>
      <Text textStyle="caption" color="text.muted" mb={4}>
        {t("credentials.description")}
      </Text>
      <Flex
        direction={{ base: "column", md: "row" }}
        align={{ base: "stretch", md: "flex-end" }}
        gap={2}
      >
        <Box flex="1">
          <PasswordField
            label={t("credentials.newToken")}
            autoComplete="new-password"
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
          variant="outline"
          flexShrink={0}
          disabled={!form.formData.token}
          loading={isPending}
          onClick={handleSave}
        >
          {t("credentials.save")}
        </Button>
      </Flex>
    </SectionCard>
  );
}
