import { useCallback, useMemo } from "react";
import { Box } from "@chakra-ui/react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiKey, FiSettings, FiUser } from "@/shared/components/icons";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { PageTabs, type PageTabItem } from "@/shared/components/ui/PageTabs";
import {
  PAGE_GUTTER_TOP,
  PAGE_GUTTER_TOP_BLEED,
  PAGE_GUTTER_X,
  PAGE_GUTTER_X_BLEED,
} from "@/shared/constants/layout";
import { useAuth } from "@/modules/auth";
import { PreferencesPanel } from "@/modules/settings/presentation/components/PreferencesPanel";
import { ProfilePanel } from "@/modules/settings/presentation/components/ProfilePanel";
import { SecurityPanel } from "@/modules/settings/presentation/components/SecurityPanel";

const TABS = ["profile", "preferences", "security"] as const;
type SettingsTab = (typeof TABS)[number];

const isTab = (value: string | null): value is SettingsTab =>
  TABS.includes(value as SettingsTab);

/** Configurações: Perfil, Preferências and Segurança. The tab is in the URL
 *  (`?tab=`), so a link can open one of them. */
export function SettingsPage() {
  const { t } = useTranslation("settings");
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab: SettingsTab = isTab(requested) ? requested : "profile";

  const items = useMemo<PageTabItem[]>(
    () => [
      { value: "profile", label: t("page.tabs.profile"), icon: <FiUser /> },
      {
        value: "preferences",
        label: t("page.tabs.preferences"),
        icon: <FiSettings />,
      },
      { value: "security", label: t("page.tabs.security"), icon: <FiKey /> },
    ],
    [t],
  );

  const handleTab = useCallback(
    (value: string) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value === "profile") next.delete("tab");
          else next.set("tab", value);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  // The shell renders a page only with a session.
  if (!user) return null;

  return (
    <>
      <PageHeader
        icon={FiSettings}
        title={t("page.title")}
        description={t("page.description", { name: user.name })}
      />
      <Box mx={PAGE_GUTTER_X_BLEED} mt={PAGE_GUTTER_TOP_BLEED} pb="10">
        <PageTabs
          items={items}
          value={tab}
          onChange={handleTab}
          ariaLabel={t("page.tabs.label")}
          px={PAGE_GUTTER_X}
        >
          <Box px={PAGE_GUTTER_X} pt={PAGE_GUTTER_TOP}>
            {tab === "profile" ? (
              <ProfilePanel user={user} />
            ) : tab === "preferences" ? (
              <PreferencesPanel />
            ) : (
              <SecurityPanel user={user} />
            )}
          </Box>
        </PageTabs>
      </Box>
    </>
  );
}
