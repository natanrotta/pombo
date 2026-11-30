import { test, expect } from "../../fixtures/auth.fixture";
import { apiTokenApi } from "../../fixtures/api-client";
import { uniqueName } from "../../fixtures/test-data";
import { ApiTokenPage } from "../../pages/account/ApiTokenPage.page";

/** API tokens (`/api`): one token per agent, shown once, revoked one by one. */
test.describe("API Token", () => {
  let apiTokenPage: ApiTokenPage;
  let name: string;

  test.beforeEach(async ({ page }) => {
    name = uniqueName("E2E Token");
    apiTokenPage = new ApiTokenPage(page);
    await apiTokenPage.goto();
  });

  test.afterEach(async () => {
    try {
      const tokens = await apiTokenApi.list();
      for (const token of tokens.filter((item) => item.name === name)) {
        await apiTokenApi.revoke(token.id);
      }
    } catch {
      // Best-effort cleanup — never fail the test on cleanup.
    }
  });

  test("creates a token that only reads, reveals it once and lists its prefix", async ({
    page,
  }) => {
    await apiTokenPage.openCreate();
    // The safest token is the default.
    await expect(apiTokenPage.readScope).toBeChecked();
    await expect(apiTokenPage.sendScope).not.toBeChecked();
    await expect(apiTokenPage.recipientsInput).not.toBeVisible();

    await apiTokenPage.nameInput.fill(name);
    await apiTokenPage.submitCreate();

    await expect(apiTokenPage.revealTokenInput).toHaveValue(/^pgo_/);
    await expect(apiTokenPage.revealCopyButton).toBeVisible();
    const token = await apiTokenPage.revealTokenInput.inputValue();
    await apiTokenPage.closeReveal();

    const card = apiTokenPage.cardByName(name);
    await expect(card.getByText(/^pgo_/)).toBeVisible();
    await expect(card.getByText(/^enviar$|^send$/i)).not.toBeVisible();

    // It never comes back, not even after a reload.
    await page.reload();
    await expect(card).toBeVisible();
    await expect(page.getByText(token)).not.toBeVisible();
  });

  test("a token that sends can be limited to some recipients", async () => {
    await apiTokenPage.openCreate();
    await apiTokenPage.nameInput.fill(name);
    await apiTokenPage.toggle(apiTokenPage.sendScope);
    await expect(apiTokenPage.mediaUrlsOption).not.toBeChecked();
    await apiTokenPage.recipientsInput.fill("5511999990000");
    await apiTokenPage.submitCreate();
    await apiTokenPage.closeReveal();

    await expect(apiTokenPage.cardByName(name)).toContainText(
      /envia só para 1 destinatário|can only message 1 recipient/i,
    );
  });

  test("revokes a token through the confirm dialog", async ({ page }) => {
    await apiTokenPage.openCreate();
    await apiTokenPage.nameInput.fill(name);
    await apiTokenPage.submitCreate();
    await apiTokenPage.closeReveal();

    await apiTokenPage.clickRevoke(name);
    // The only place that tells the user about the revocation window.
    await expect(apiTokenPage.confirmDialog).toContainText(
      /60 segundos|60 seconds/i,
    );
    await apiTokenPage.confirmConfirmButton.click();

    await expect(
      page
        .getByTestId("toast")
        .filter({ hasText: /token revogado|token revoked/i }),
    ).toBeVisible();
    await expect(apiTokenPage.cardByName(name)).not.toBeVisible();
  });

  test("downloads the Postman collection as a JSON file", async ({ page }) => {
    const download = await apiTokenPage.downloadCollection();

    expect(download.suggestedFilename()).toBe(
      "pingo-api.postman_collection.json",
    );
    await expect(
      page
        .getByTestId("toast")
        .filter({ hasText: /collection baixada|collection downloaded/i }),
    ).toBeVisible();
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("rejects a token with no name, no scope or a bad recipient", async () => {
    await apiTokenPage.openCreate();
    await apiTokenPage.toggle(apiTokenPage.readScope);
    await apiTokenPage.submitCreate();
    await expect(apiTokenPage.nameError).toBeVisible();
    await expect(apiTokenPage.scopeError).toBeVisible();

    await apiTokenPage.nameInput.fill(name);
    await apiTokenPage.toggle(apiTokenPage.sendScope);
    await apiTokenPage.recipientsInput.fill("Ana");
    await apiTokenPage.submitCreate();
    await expect(apiTokenPage.recipientsError).toBeVisible();

    expect((await apiTokenApi.list()).map((token) => token.name)).not.toContain(
      name,
    );
  });

  test("canceling the revoke keeps the token", async () => {
    await apiTokenPage.openCreate();
    await apiTokenPage.nameInput.fill(name);
    await apiTokenPage.submitCreate();
    await apiTokenPage.closeReveal();

    await apiTokenPage.clickRevoke(name);
    await apiTokenPage.confirmCancelButton.click();

    await expect(apiTokenPage.confirmDialog).not.toBeVisible();
    await expect(apiTokenPage.cardByName(name)).toBeVisible();
    expect((await apiTokenApi.list()).map((token) => token.name)).toContain(
      name,
    );
  });
});
