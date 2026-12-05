import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { WIDE_SHELL_QUERY } from "@/shared/constants/layout";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";

vi.mock("@/modules/auth/presentation/context/useAuth", () => ({
  useAuth: () => ({
    user: { name: "Ana Teste", email: "ana@teste.com", avatarUrl: "" },
    signOut: vi.fn(),
    isSubmitting: false,
    updateProfile: vi.fn(),
  }),
}));

const { AppShell } = await import("./AppShell");

const originalMatchMedia = window.matchMedia;

/** The setup's `matchMedia` matches nothing: a narrow screen. */
function useWideScreen() {
  window.matchMedia = (query: string) =>
    ({
      ...originalMatchMedia(query),
      matches: query === WIDE_SHELL_QUERY,
    }) as MediaQueryList;
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

function renderShell(path: string, hasUnread = false) {
  return renderWithProviders(
    <AppShell hasUnread={hasUnread}>
      <p>page</p>
    </AppShell>,
    { initialEntries: [path] },
  );
}

const DOT = '[data-cy="nav-unread-dot"]';
const nav = () =>
  screen.getByRole("navigation", { name: "Navegação principal" });
const link = (name: RegExp) => within(nav()).getByRole("link", { name });

describe("AppShell on a wide screen", () => {
  it("marks the item of the route as the current page, and follows it", async () => {
    useWideScreen();
    renderShell("/devices/abc");

    expect(link(/^Dispositivos$/)).toHaveAttribute("aria-current", "page");
    expect(
      within(nav())
        .getAllByRole("link")
        .filter((item) => item.hasAttribute("aria-current")),
    ).toHaveLength(1);

    await userEvent.click(link(/^Modelos$/));
    expect(link(/^Modelos$/)).toHaveAttribute("aria-current", "page");
    expect(link(/^Dispositivos$/)).not.toHaveAttribute("aria-current");
  });

  it("marks nothing on a route with no item of its own (Configurações)", () => {
    useWideScreen();
    renderShell(ROUTE_PATHS.settings);

    expect(within(nav()).getAllByRole("link")).toHaveLength(5);
    expect(document.querySelector("[aria-current]")).not.toBeInTheDocument();
  });

  it("lists Conversas, Contatos, Dispositivos, Modelos and API e MCP (the Sandbox is a tab of a device), and the account menu", () => {
    useWideScreen();
    renderShell("/inbox");

    expect(
      within(nav())
        .getAllByRole("link")
        .map((item) => item.getAttribute("aria-label")),
    ).toEqual([
      "Conversas",
      "Contatos",
      "Dispositivos",
      "Modelos",
      "API e MCP",
    ]);
    expect(screen.getByRole("button", { name: "Sua conta" })).toBeVisible();
    expect(screen.getByText("page")).toBeInTheDocument();
  });

  it("moves between the items with the arrows, Home and End", async () => {
    useWideScreen();
    renderShell("/inbox");

    link(/^Conversas$/).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(link(/^Contatos$/)).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(link(/^API e MCP$/)).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(link(/^Conversas$/)).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(link(/^API e MCP$/)).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(link(/^Conversas$/)).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(link(/^Conversas$/)).toHaveAttribute("aria-current", "page");
  });

  it("puts the unread dot on Conversas only while a chat is unread", () => {
    useWideScreen();
    const { rerender } = renderShell("/devices", true);

    const inbox = link(/^Conversas, com mensagens não lidas$/);
    expect(inbox.querySelector(DOT)).toBeInTheDocument();
    expect(document.querySelectorAll(DOT)).toHaveLength(1);

    rerender(
      <AppShell hasUnread={false}>
        <p>page</p>
      </AppShell>,
    );
    expect(document.querySelector(DOT)).not.toBeInTheDocument();
    expect(link(/^Conversas$/)).toBeInTheDocument();
  });

  it("is exactly the screen, with one scroll root for the page", () => {
    useWideScreen();
    const { container } = renderShell("/inbox");

    const shell = container.querySelector("[data-app-shell]");
    expect(shell).toHaveAttribute("data-layout", "wide");
    expect(shell).toHaveStyle({ height: "100dvh", overflow: "hidden" });
    expect(screen.getByRole("main")).toHaveAttribute("data-app-scroll");
    expect(screen.getByRole("main")).toHaveStyle({ overflowY: "auto" });
  });
});

describe("AppShell on a narrow screen", () => {
  it("drops the rail for the bottom navigation, with the same items and the account menu", async () => {
    const { container } = renderShell("/templates", true);

    expect(container.querySelector("[data-app-shell]")).toHaveAttribute(
      "data-layout",
      "narrow",
    );
    expect(
      screen.queryByRole("img", { name: "Pingo" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    expect(link(/^Modelos$/)).toHaveAttribute("aria-current", "page");
    expect(link(/não lidas$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sua conta" })).toBeVisible();

    link(/^Modelos$/).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(link(/^API e MCP$/)).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(link(/^Dispositivos$/)).toHaveFocus();
  });
});
