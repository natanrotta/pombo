import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "@/shared/i18n";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";
import { renderWithProviders } from "@/test/render";

const auth = vi.hoisted(() => ({
  updateProfile: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/modules/auth/presentation/context/useAuth", () => ({
  useAuth: () => ({
    user: { name: "Ana Teste", email: "ana@teste.com", avatarUrl: "" },
    isSubmitting: false,
    ...auth,
  }),
}));

const { PreferencesPanel } = await import("./PreferencesPanel");
const { AccountMenu } = await import("@/shared/components/layout/AccountMenu");

beforeEach(() => {
  vi.clearAllMocks();
  auth.updateProfile.mockResolvedValue(undefined);
});

afterEach(() => {
  document.documentElement.style.removeProperty("font-size");
  vi.restoreAllMocks();
});

describe("PreferencesPanel", () => {
  it("offers the three themes and shares the choice with the account menu", async () => {
    renderWithProviders(
      <>
        <PreferencesPanel />
        <AccountMenu placement="right-end" />
      </>,
    );
    const themes = screen.getByRole("radiogroup", { name: "Tema" });
    expect(themes).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Sistema" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Escuro" }));
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Escuro" })).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );

    await userEvent.click(screen.getByRole("button", { name: "Sua conta" }));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Mudar para tema claro" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Claro" })).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );
  });

  it("applies the text size at once and keeps it for this browser", async () => {
    renderWithProviders(<PreferencesPanel />);
    expect(screen.getByRole("radio", { name: /^Médio/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    await userEvent.click(screen.getByRole("radio", { name: /^Grande/ }));

    expect(document.documentElement.style.fontSize).toBe("110%");
    expect(localStorage.getItem(STORAGE_KEYS.textSize)).toBe("lg");
    expect(screen.getByRole("radio", { name: /^Grande/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("starts from the size this browser kept", () => {
    localStorage.setItem(STORAGE_KEYS.textSize, "sm");
    renderWithProviders(<PreferencesPanel />);

    expect(screen.getByRole("radio", { name: /^Pequeno/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("switches the language of the interface and of the e-mails on the profile", async () => {
    const changeLanguage = vi
      .spyOn(i18n, "changeLanguage")
      .mockResolvedValue(i18n.t);
    renderWithProviders(<PreferencesPanel />);

    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Idioma" }),
      "en",
    );

    expect(changeLanguage).toHaveBeenCalledWith("en");
    await waitFor(() =>
      expect(auth.updateProfile).toHaveBeenCalledWith({ language: "en" }),
    );
  });
});
