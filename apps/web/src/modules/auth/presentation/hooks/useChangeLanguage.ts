import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useErrorHandler } from "@/core/query/useErrorHandler";
import { useNotify } from "@/shared/hooks/useNotify";
import { useAuth } from "@/modules/auth/presentation/context/useAuth";

const LANGUAGES = [
  { value: "pt-BR", flag: "🇧🇷", code: "pt-br" },
  { value: "en", flag: "🇺🇸", code: "en" },
  { value: "es", flag: "🇪🇸", code: "es" },
] as const;

export interface LanguageOption {
  value: (typeof LANGUAGES)[number]["value"];
  flag: string;
  code: string;
  /** The name in the language itself ("Português", "English", "Español"), so
   *  the picker reads natively whatever the interface language is. */
  label: string;
}

/**
 * The interface language: the options, the current one, and the switch. The
 * switch applies at once, says so in a toast and, with a session, saves the
 * choice on the profile.
 */
export function useChangeLanguage() {
  const { i18n, t } = useTranslation("common");
  const { user, updateProfile } = useAuth();
  const { handleError } = useErrorHandler();
  const { showInfo } = useNotify();
  const current = i18n.language;

  const languages = useMemo<LanguageOption[]>(
    () => LANGUAGES.map((lang) => ({ ...lang, label: nativeName(lang.value) })),
    [],
  );

  const changeLanguage = useCallback(
    async (language: string) => {
      if (language === current) return;
      const selected = languages.find(({ value }) => value === language);
      await i18n.changeLanguage(language);
      showInfo(
        `${selected?.flag ?? ""} ${t("language.changed", {
          language: selected?.label ?? language,
        })}`.trim(),
      );
      if (!user) return;
      try {
        await updateProfile({ language });
      } catch (error) {
        handleError(error);
      }
    },
    [current, languages, i18n, showInfo, t, user, updateProfile, handleError],
  );

  return { language: current, languages, changeLanguage };
}

function nativeName(locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(
      locale,
    );
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : locale;
  } catch {
    return locale;
  }
}
