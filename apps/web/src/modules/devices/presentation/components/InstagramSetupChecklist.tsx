import { useTranslation } from "react-i18next";
import { SetupChecklist } from "@/modules/devices/presentation/components/SetupChecklist";
import { useInstagramSetup } from "@/modules/devices/presentation/hooks/useInstagramDevices";

/** What is left to do in Meta's console and in the Instagram app. */
export function InstagramSetupChecklist() {
  const { t } = useTranslation("devices");
  const { data: setup, isError, refetch } = useInstagramSetup();

  return (
    <SetupChecklist
      setup={setup}
      isError={isError}
      onRetry={() => void refetch()}
      textsKey="instagramSetup"
      moreSteps={[
        t("instagramSetup.steps.access"),
        t("instagramSetup.steps.review"),
        t("instagramSetup.steps.test"),
      ]}
      dataCy="instagram-setup"
    />
  );
}
