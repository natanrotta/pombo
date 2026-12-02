import { type Page } from "@playwright/test";
import { test, expect } from "../../fixtures/auth.fixture";
import {
  createMockDevice,
  createMockInstagramDevice,
  createMockInteraction,
} from "../../fixtures/test-data";
import { InteractionsPage } from "../../pages/instagram/InteractionsPage.page";

/**
 * The comments and mentions screen.
 *
 * Only Meta's webhooks create an interaction, and the e2e backend has no Meta
 * app, so neither the Instagram account nor its comments can exist there: the
 * device list and the Instagram routes are answered here.
 */
const ACCOUNT = createMockInstagramDevice({
  id: "0e2e0000-0000-4000-8000-00000000a001",
  name: "Loja no Instagram",
});
const COMMENT = createMockInteraction({
  id: "0e2e0000-0000-4000-8000-00000000c001",
  deviceId: ACCOUNT.id,
  text: "Quanto custa o vestido?",
});
const MENTION = createMockInteraction({
  id: "0e2e0000-0000-4000-8000-00000000c002",
  deviceId: ACCOUNT.id,
  kind: "MENTION",
  commentId: null,
  username: "bia",
  text: "Olha que loja linda",
  canReplyInPublic: false,
  canReplyInPrivate: false,
  canHide: false,
});

async function mockDevices(page: Page, devices: unknown[] = [ACCOUNT]) {
  await page.route("**/api/devices", (route) =>
    route.fulfill({ json: { ok: true, data: devices } }),
  );
}

/** Answers the list and keeps each body it got. */
async function mockInteractions(
  page: Page,
  pages: { interactions: unknown[]; nextBefore: string | null }[],
) {
  const bodies: unknown[] = [];
  await page.route("**/api/instagram/interactions/list", (route) => {
    const body = route.request().postDataJSON() as { before?: string };
    bodies.push(body);
    const answer = body.before ? pages[1] : pages[0];
    return route.fulfill({ json: { ok: true, data: answer } });
  });
  return bodies;
}

test.describe("Instagram Interaction List", () => {
  let interactionsPage: InteractionsPage;

  test.beforeEach(({ page }) => {
    interactionsPage = new InteractionsPage(page);
  });

  test("lists comments and mentions, and loads the next page", async ({
    page,
  }) => {
    await mockDevices(page);
    const bodies = await mockInteractions(page, [
      { interactions: [COMMENT], nextBefore: "cursor-1" },
      { interactions: [MENTION], nextBefore: null },
    ]);
    await interactionsPage.goto();

    await expect(interactionsPage.pageTitle).toBeVisible();
    await expect(interactionsPage.card(COMMENT.text)).toBeVisible();
    await expect(
      page.getByRole("link", { name: /abrir a publicação|open the post/i }),
    ).toHaveAttribute("href", COMMENT.permalink ?? "");

    await interactionsPage.loadMoreButton.click();
    await expect(page.getByText(MENTION.text)).toBeVisible();
    await expect(interactionsPage.loadMoreButton).toBeHidden();
    expect(bodies[1]).toMatchObject({ before: "cursor-1" });
  });

  test("filters by account and kind", async ({ page }) => {
    await mockDevices(page);
    const bodies = await mockInteractions(page, [
      { interactions: [COMMENT, MENTION], nextBefore: null },
    ]);
    await interactionsPage.goto();
    await expect(interactionsPage.card(COMMENT.text)).toBeVisible();

    await interactionsPage.accountFilter.selectOption(ACCOUNT.id);
    await interactionsPage.kindFilter.selectOption("MENTION");
    await expect
      .poll(() => bodies.at(-1))
      .toMatchObject({ deviceId: ACCOUNT.id, kind: "MENTION" });
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("says when nothing arrived yet", async ({ page }) => {
    await mockDevices(page);
    await mockInteractions(page, [{ interactions: [], nextBefore: null }]);
    await interactionsPage.goto();

    await expect(interactionsPage.emptyState).toBeVisible();
  });

  test("without an Instagram account, points to the devices", async ({
    page,
  }) => {
    await mockDevices(page, [
      createMockDevice({
        id: "0e2e0000-0000-4000-8000-00000000d001",
        name: "Vendas",
      }),
    ]);
    let asked = false;
    await page.route("**/api/instagram/interactions/list", (route) => {
      asked = true;
      return route.abort();
    });
    await interactionsPage.goto();

    await expect(interactionsPage.noAccountState).toBeVisible();
    await page
      .getByRole("button", { name: /ir para dispositivos|go to devices/i })
      .click();
    await expect(page).toHaveURL(/\/devices$/);
    expect(asked).toBe(false);
  });
});
