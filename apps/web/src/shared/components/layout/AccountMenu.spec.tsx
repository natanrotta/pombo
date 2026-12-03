import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import i18n from "@/shared/i18n";
import { renderWithProviders } from "@/test/render";

const auth = vi.hoisted(() => ({
  signOut: vi.fn(),
  updateProfile: vi.fn(),
}));
vi.mock("@/modules/auth/presentation/context/useAuth", () => ({
  useAuth: () => ({
    user: { name: "Ana Teste", email: "ana@teste.com", avatarUrl: "" },
    isSubmitting: false,
    ...auth,
  }),
}));

const colorMode = vi.hoisted(() => ({ toggleColorMode: vi.fn() }));
vi.mock("@/components/ui/color-mode", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useColorMode: () => ({ colorMode: "light", ...colorMode }),
}));

const { AccountMenu } = await import("./AccountMenu");

function renderMenu() {
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<AccountMenu placement="right-end" />} />
      <Route path="/settings" element={<p>settings page</p>} />
    </Routes>,
  );
}

const trigger = () => screen.getByRole("button", { name: "Sua conta" });

async function openMenu() {
  await userEvent.click(trigger());
  return screen.findByRole("menu");
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AccountMenu", () => {
  it("shows who is signed in, the build version, and no help or contact", async () => {
    renderMenu();
    await openMenu();

    expect(screen.getByText("Ana Teste")).toBeInTheDocument();
    expect(screen.getByText("ana@teste.com")).toBeInTheDocument();
    // __APP_VERSION__ is "test" under Vitest.
    expect(document.querySelector('[data-cy="app-version"]')).toHaveTextContent(
      "test",
    );
    expect(
      screen.queryByRole("menuitem", { name: /ajuda|fale conosco/i }),
    ).not.toBeInTheDocument();
  });

  it("opens Configurações", async () => {
    renderMenu();
    await openMenu();
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Configurações" }),
    );
    expect(await screen.findByText("settings page")).toBeInTheDocument();
  });

  it("switches the theme", async () => {
    renderMenu();
    await openMenu();
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Mudar para tema escuro" }),
    );
    expect(colorMode.toggleColorMode).toHaveBeenCalledTimes(1);
  });

  it("switches the language and saves it on the profile", async () => {
    const changeLanguage = vi
      .spyOn(i18n, "changeLanguage")
      .mockResolvedValue(i18n.t);
    renderMenu();
    await openMenu();

    expect(
      screen.getByRole("menuitemradio", { name: /^Português/ }),
    ).toHaveAttribute("aria-checked", "true");
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: "English" }),
    );

    expect(changeLanguage).toHaveBeenCalledWith("en");
    await waitFor(() =>
      expect(auth.updateProfile).toHaveBeenCalledWith({ language: "en" }),
    );
  });

  it("signs out", async () => {
    renderMenu();
    await openMenu();
    // The version sits on its own row, outside the item's name.
    await userEvent.click(screen.getByRole("menuitem", { name: "Sair" }));
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it("works from the keyboard: Enter opens, the arrows move, Escape closes", async () => {
    renderMenu();
    trigger().focus();
    await userEvent.keyboard("{Enter}");
    const menu = await screen.findByRole("menu");
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    // Opened from the keyboard, the menu takes the focus (on the next frame)
    // with its first item highlighted, so the arrows go on from there.
    await waitFor(() => expect(menu).toHaveFocus());
    const settings = screen.getByRole("menuitem", { name: "Configurações" });
    const theme = screen.getByRole("menuitem", {
      name: "Mudar para tema escuro",
    });
    await waitFor(() => expect(settings).toHaveAttribute("data-highlighted"));

    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(theme).toHaveAttribute("data-highlighted"));
    expect(settings).not.toHaveAttribute("data-highlighted");
    await userEvent.keyboard("{ArrowUp}");
    await waitFor(() => expect(settings).toHaveAttribute("data-highlighted"));

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(menu).not.toBeVisible());
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
  });
});
