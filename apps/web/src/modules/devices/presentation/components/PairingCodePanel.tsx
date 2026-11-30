import { Button, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FormField } from "@/shared/components/forms/FormField";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { useFormState } from "@/shared/hooks/useFormState";
import { unformatPhone } from "@/shared/utils/phone";
import { useRequestPairingCode } from "@/modules/devices/presentation/hooks/useDevices";

interface PairingCodePanelProps {
  deviceId: string;
}

/** Pairs without a camera: the number first, then the code to type on it. */
export function PairingCodePanel({ deviceId }: PairingCodePanelProps) {
  const { t } = useTranslation("devices");
  const requestCode = useRequestPairingCode(deviceId);
  const form = useFormState<{ phone: string }>(
    { phone: "" },
    {
      // With the country code, from 8 to 15 digits (E.164).
      phone: (value) =>
        /^\d{8,15}$/.test(unformatPhone(value)) ? null : "invalid",
    },
  );

  const handleRequest = () => {
    if (form.validate()) requestCode.mutate(form.formData.phone);
  };

  const code = requestCode.data?.code;

  return (
    <Flex direction="column" gap={4} w="full">
      <FormField
        label={t("pairingCode.phone")}
        placeholder="+55 11 99999-9999"
        helperText={t("pairingCode.phoneHelper")}
        inputMode="tel"
        autoFocus
        value={form.formData.phone}
        onChange={(value) => form.setField("phone", value)}
        error={form.errors.phone ? t("pairingCode.phoneInvalid") : undefined}
      />
      {code && (
        <Flex direction="column" align="center" gap={2}>
          <Flex align="center" gap={2}>
            <Text textStyle="numericLg" color="text.primary">
              {code}
            </Text>
            <CopyButton value={code} ariaLabel={t("pairingCode.copy")} />
          </Flex>
          <Text fontSize="sm" color="text.secondary" textAlign="center">
            {t("pairingCode.instructions")}
          </Text>
        </Flex>
      )}
      <Button
        alignSelf="center"
        variant={code ? "outline" : "solid"}
        loading={requestCode.isPending}
        onClick={handleRequest}
      >
        {t(code ? "pairingCode.requestAgain" : "pairingCode.request")}
      </Button>
    </Flex>
  );
}
