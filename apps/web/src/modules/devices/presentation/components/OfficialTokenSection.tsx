import { useTranslation } from "react-i18next";
import { TokenSection } from "@/modules/devices/presentation/components/TokenSection";
import { useUpdateOfficialToken } from "@/modules/devices/presentation/hooks/useOfficialDevices";

/** Replaces the token of an official number. */
export function OfficialTokenSection({ deviceId }: { deviceId: string }) {
  const { t } = useTranslation("devices");
  const { mutate, reset, isPending } = useUpdateOfficialToken(deviceId);

  return (
    <TokenSection
      description={t("credentials.description")}
      isSaving={isPending}
      onSave={(token, onSaved) =>
        mutate(token, {
          onSuccess: onSaved,
          // It also holds the token. The field keeps it, to be corrected.
          onSettled: () => reset(),
        })
      }
      dataCy="official-token"
    />
  );
}
