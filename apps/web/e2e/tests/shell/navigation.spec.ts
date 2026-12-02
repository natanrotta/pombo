import { test, expect } from "../../fixtures/auth.fixture";
import { AppShellPage } from "../../pages/shell/AppShell.page";
import { ProfilePage } from "../../pages/settings/ProfilePage.page";

test.describe("Shell Navigation", () => {
  let shell: AppShellPage;

  test.beforeEach(async ({ page }) => {
    shell = new AppShellPage(page);
    await page.goto("/devices");
  });

  test("navigates through every rail item and marks the active one", async ({ page }) => {
    const targets = [
      {
        name: /^conversas$|^inbox$/i,
        url: /\/inbox$/,
        heading: /^conversas$|^inbox$/i,
      },
      {
        name: /^comentários e menções$|^comments and mentions$/i,
        url: /\/comments$/,
        heading: /^comentários e menções$|^comments and mentions$/i,
      },
      {
        name: /^modelos$|^templates$/i,
        url: /\/templates$/,
        heading: /^modelos$|^templates$/i,
      },
      {
        name: /^aprovações$|^approvals$/i,
        url: /\/approvals$/,
        heading: /^aprovações$|^approvals$/i,
      },
      { name: /^sandbox$/i, url: /\/sandbox$/, heading: /^sandbox$/i },
      { name: /^perfil$|^profile$/i, url: /\/perfil$/, heading: /^perfil$|^profile$/i },
      { name: /^api$/i, url: /\/api$/, heading: /^api e mcp$|^api and mcp$/i },
      { name: /dispositivos|devices/i, url: /\/devices$/, heading: /dispositivos|devices/i },
    ];

    for (const target of targets) {
      await shell.clickNav(target.name);
      await expect(page).toHaveURL(target.url);
      await expect(page.getByRole("heading", { level: 1, name: target.heading })).toBeVisible();
      await expect(shell.navLink(target.name)).toHaveAttribute("aria-current", "page");
    }
  });

  test("shows the name of a rail icon on hover and on keyboard focus", async ({ page }) => {
    await shell.navLink(/^sandbox$/i).hover();
    await expect(shell.navTooltip(/^sandbox$/i)).toBeVisible();

    await shell.navLink(/^sandbox$/i).focus();
    await page.keyboard.press("Tab");
    await expect(shell.navLink(/^api$/i)).toBeFocused();
    await expect(shell.navTooltip(/^api$/i)).toBeVisible();
  });

  test("toggles color mode from the user menu", async () => {
    const before = await shell.getColorMode();

    await shell.toggleColorMode();

    const after = await shell.getColorMode();
    expect(after).not.toBe(before);
    expect(["light", "dark"]).toContain(after);
  });

  test("signs out and returns to the sign-in page", async ({ page }) => {
    // The signed-in session is shared across the whole suite (single seed
    // account, workers: 1) — a real sign-out bumps the seed user's
    // tokenVersion server-side and kills every later spec's storageState.
    // Fulfilling the request locally lets the SPA run its full client-side
    // sign-out path (clear user, clear query cache, redirect) without ever
    // reaching the real endpoint. Mirrors the real 204 the controller sends
    // (`AuthController.signOut`).
    await page.route("**/api/auth/sign-out", (route) => route.fulfill({ status: 204 }));

    await shell.signOut();

    await expect(page).toHaveURL(/\/sign-in/, { timeout: 10000 });
    await expect(shell.userMenuTrigger).not.toBeVisible();
  });

  test.describe("Profile language switch", () => {
    let profilePage: ProfilePage;

    test.beforeEach(async ({ page }) => {
      profilePage = new ProfilePage(page);
      await profilePage.goto();
    });

    test.afterEach(async ({ page }) => {
      try {
        // The seed account's language is server-side state shared by the
        // whole suite — restore it even if the assertions above failed.
        const cleanup = new ProfilePage(page);
        await cleanup.goto();
        await cleanup.selectLanguage("pt-BR");
      } catch {
        // Best-effort cleanup — never fail the test on cleanup.
      }
    });

    test("switches the nav labels and restores pt-BR", async () => {
      await profilePage.selectLanguage("en");
      await expect(shell.navLink(/^devices$/i)).toBeVisible({ timeout: 10000 });

      await profilePage.selectLanguage("pt-BR");
      await expect(shell.navLink(/dispositivos/i)).toBeVisible({ timeout: 10000 });
    });
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("shows the 404 page for an unknown route with a back-home action", async ({ page }) => {
    await page.goto("/this-route-does-not-exist");

    await expect(shell.notFoundHeading).toBeVisible();

    await shell.notFoundBackHomeButton.click();
    await expect(page).toHaveURL(/\/devices$/, { timeout: 10000 });
  });

  test.describe("Mobile bottom nav", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("navigates via the bottom nav", async ({ page }) => {
      await shell.clickNav(/^sandbox$/i);

      await expect(page).toHaveURL(/\/sandbox$/);
      await expect(page.getByRole("heading", { level: 1, name: /^sandbox$/i })).toBeVisible();
    });

    test("shows every item, inside the bar", async () => {
      const links = shell.mainNav.getByRole("link");
      await expect(links).toHaveCount(8);
      for (const link of await links.all()) {
        await expect(link).toBeInViewport({ ratio: 1 });
      }
    });
  });
});
