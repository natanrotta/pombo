import { useTranslation } from "react-i18next";
import { TokenSection } from "@/modules/devices/presentation/components/TokenSection";
import { useUpdateInstagramToken } from "@/modules/devices/presentation/hooks/useInstagramDevices";

/** Replaces the token of an account of Instagram. */
export function InstagramTokenSection({ deviceId }: { deviceId: string }) {
  const { t } = useTranslation("devices");
  const { mutate, reset, isPending } = useUpdateInstagramToken(deviceId);

  return (
    <TokenSection
      description={t("credentials.instagramDescription")}
      isSaving={isPending}
      onSave={(token, onSaved) =>
        mutate(token, {
          onSuccess: onSaved,
          // It also holds the token. The field keeps it, to be corrected.
          onSettled: () => reset(),
        })
      }
      dataCy="instagram-token"
    />
  );
}
