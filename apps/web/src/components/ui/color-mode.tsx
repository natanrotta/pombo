import { ThemeProvider, useTheme } from "next-themes";
import type { ThemeProviderProps } from "next-themes";

export interface ColorModeProviderProps extends ThemeProviderProps {}

export function ColorModeProvider(props: ColorModeProviderProps) {
  return (
    <ThemeProvider attribute="class" disableTransitionOnChange {...props} />
  );
}

export type ColorMode = "light" | "dark";

/** What the user chose: a mode, or "system" to follow the computer. */
export type ColorModePreference = ColorMode | "system";

export interface UseColorModeReturn {
  colorMode: ColorMode;
  setColorMode: (colorMode: ColorMode) => void;
  toggleColorMode: () => void;
  preference: ColorModePreference;
  setPreference: (preference: ColorModePreference) => void;
}

/**
 * Drop-in replacement for the v2 `useColorMode`, backed by `next-themes`.
 *
 * Falls back to "light" explicitly: before next-themes resolves (first render)
 * both values are `undefined`, and consumers gating on `colorMode === "dark"`
 * must not read `undefined` as a silent dark/light coin-flip.
 */
export function useColorMode(): UseColorModeReturn {
  const { theme, resolvedTheme, setTheme, forcedTheme } = useTheme();
  const colorMode = forcedTheme || resolvedTheme || "light";
  const toggleColorMode = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  };
  return {
    colorMode: colorMode as ColorMode,
    setColorMode: setTheme,
    toggleColorMode,
    preference: isPreference(theme) ? theme : "system",
    setPreference: setTheme,
  };
}

const isPreference = (value: unknown): value is ColorModePreference =>
  value === "light" || value === "dark" || value === "system";

export function useColorModeValue<T>(light: T, dark: T) {
  const { colorMode } = useColorMode();
  return colorMode === "dark" ? dark : light;
}
