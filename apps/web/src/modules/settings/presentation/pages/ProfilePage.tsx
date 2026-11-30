import { useTranslation } from "react-i18next";
import { FiSliders } from "@/shared/components/icons";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ProfileTab } from "@/modules/settings/presentation/components/ProfileTab";

/** Standalone "Perfil" screen: identity, personal data, browser preferences
 *  (language + theme) and the password action. */
export function ProfilePage() {
  const { t } = useTranslation("settings");

  return (
    <>
      <PageHeader
        icon={FiSliders}
        title={t("profilePage.title")}
        description={t("profilePage.description")}
      />
      <ProfileTab />
    </>
  );
}
