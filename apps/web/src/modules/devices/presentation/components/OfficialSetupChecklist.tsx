import { useTranslation } from "react-i18next";
import { SetupChecklist } from "@/modules/devices/presentation/components/SetupChecklist";
import { useOfficialSetup } from "@/modules/devices/presentation/hooks/useOfficialDevices";

/** What is left to do in Meta's console for an official number. */
export function OfficialSetupChecklist() {
  const { t } = useTranslation("devices");
  const { data: setup, isError, refetch } = useOfficialSetup();

  return (
    <SetupChecklist
      setup={setup}
      isError={isError}
      onRetry={() => void refetch()}
      textsKey="setup"
      moreSteps={[t("setup.steps.live"), t("setup.steps.test")]}
      dataCy="official-setup"
    />
  );
}
