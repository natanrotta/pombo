import { type Page, type Locator } from "@playwright/test";

/**
 * The persistent app chrome mounted on every authenticated route: the
 * primary nav (icon rail on desktop, bottom capsule on mobile — see `mainNav`),
 * the user menu (profile / color mode / sign out), and the 404 fallback it renders for an unmatched route.
 */
export class AppShellPage {
  readonly page: Page;
  /**
   * `SidebarNavItems` and `MobileBottomNav` both render a
   * `<nav aria-label="Navegação principal">` landmark — one hidden by a CSS
   * breakpoint, never unmounted. `.filter({ visible: true })` resolves to
   * whichever one the current viewport actually shows instead of reaching
   * for `nth()`/`first()`, so the same locator drives both the desktop
   * rail and the mobile bottom-nav specs.
   */
  readonly mainNav: Locator;
  readonly userMenuTrigger: Locator;
  readonly userMenuProfileItem: Locator;
  readonly userMenuColorModeItem: Locator;
  readonly userMenuSignOutItem: Locator;
  readonly notFoundHeading: Locator;
  readonly notFoundBackHomeButton: Locator;

  constructor(page: Page) {
    this.page = page;

    this.mainNav = page
      .getByRole("navigation", { name: /navegação principal|main navigation/i })
      .filter({ visible: true });

    this.userMenuTrigger = page.getByTestId("user-menu-trigger");
    this.userMenuProfileItem = page.getByRole("menuitem", {
      name: /^perfil$|^profile$/i,
    });
    this.userMenuColorModeItem = page.getByRole("menuitem", {
      name: /mudar para tema|switch to (light|dark) theme/i,
    });
    this.userMenuSignOutItem = page.getByTestId("user-menu-sign-out");

    this.notFoundHeading = page.getByRole("heading", { name: "404" });
    this.notFoundBackHomeButton = page.getByRole("button", {
      name: /voltar ao início|back to home/i,
    });
  }

  /** The nav link for a given item, scoped to whichever landmark is
   *  actually visible at the current viewport. */
  navLink(name: RegExp): Locator {
    return this.mainNav.getByRole("link", { name });
  }

  async clickNav(name: RegExp): Promise<void> {
    await this.navLink(name).click();
  }

  /** The name a rail icon shows on hover or keyboard focus. */
  navTooltip(name: RegExp): Locator {
    return this.page.getByRole("tooltip", { name });
  }

  async openUserMenu(): Promise<void> {
    await this.userMenuTrigger.click();
  }

  async toggleColorMode(): Promise<void> {
    await this.openUserMenu();
    await this.userMenuColorModeItem.click();
  }

  /** `next-themes` writes the explicit choice synchronously on toggle —
   *  safe to read right after the click resolves, no poll needed. */
  async getColorMode(): Promise<string | null> {
    return this.page.evaluate(() => localStorage.getItem("pingo-color-mode"));
  }

  async signOut(): Promise<void> {
    await this.openUserMenu();
    await this.userMenuSignOutItem.click();
  }
}
