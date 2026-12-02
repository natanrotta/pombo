import { type Page } from "@playwright/test";
import { test, expect } from "../../fixtures/auth.fixture";
import {
  createMockInstagramDevice,
  createMockInteraction,
} from "../../fixtures/test-data";
import { InteractionsPage } from "../../pages/instagram/InteractionsPage.page";

/**
 * Answering a comment, in public or in private, and hiding it.
 *
 * Every one of these calls Meta, which the e2e backend does not have, and the
 * comment itself only comes from Meta's webhooks: the routes are answered
 * here.
 */
const ACCOUNT = createMockInstagramDevice({
  id: "0e2e0000-0000-4000-8000-00000000a011",
  name: "Loja no Instagram",
});
const COMMENT = createMockInteraction({
  id: "0e2e0000-0000-4000-8000-00000000c011",
  deviceId: ACCOUNT.id,
  text: "Tem no tamanho M?",
});
const ACTION_URL = `**/api/instagram/devices/${ACCOUNT.id}/interactions/${COMMENT.id}`;

async function mockScreen(page: Page) {
  await page.route("**/api/devices", (route) =>
    route.fulfill({ json: { ok: true, data: [ACCOUNT] } }),
  );
  await page.route("**/api/instagram/interactions/list", (route) =>
    route.fulfill({
      json: { ok: true, data: { interactions: [COMMENT], nextBefore: null } },
    }),
  );
}

const reply = (kind: "PUBLIC" | "PRIVATE", text: string) => ({
  id: "0e2e0000-0000-4000-8000-00000000e011",
  kind,
  text,
  source: "dashboard",
  status: "SERVER_ACK",
  errorReason: null,
  createdAt: "2026-03-10T13:05:00.000Z",
});

test.describe("Instagram Interaction Reply", () => {
  let interactionsPage: InteractionsPage;

  test.beforeEach(async ({ page }) => {
    interactionsPage = new InteractionsPage(page);
    await mockScreen(page);
  });

  test("answers in public with an idempotency key", async ({ page }) => {
    let body: unknown;
    let key: string | undefined;
    await page.route(`${ACTION_URL}/reply`, (route) => {
      body = route.request().postDataJSON();
      key = route.request().headers()["idempotency-key"];
      return route.fulfill({
        json: {
          ok: true,
          data: { ...COMMENT, replies: [reply("PUBLIC", "Tem sim!")] },
        },
      });
    });
    await interactionsPage.goto();
    await interactionsPage.openPublicReply(COMMENT.text);
    await interactionsPage.sendReply("Tem sim!");

    await expect(interactionsPage.replyModal).toBeHidden();
    await expect(interactionsPage.card(COMMENT.text)).toContainText("Tem sim!");
    expect(body).toEqual({ kind: "PUBLIC", text: "Tem sim!" });
    expect(key).toBeTruthy();
  });

  test("answers in private, and it cannot be done twice", async ({ page }) => {
    await page.route(`${ACTION_URL}/reply`, (route) =>
      route.fulfill({
        json: {
          ok: true,
          data: {
            ...COMMENT,
            canReplyInPrivate: false,
            replies: [reply("PRIVATE", "Te chamei no direct")],
          },
        },
      }),
    );
    await interactionsPage.goto();
    await interactionsPage.openPrivateReply(COMMENT.text);
    await interactionsPage.replyInput.fill("Te chamei no direct");
    await expect(interactionsPage.replyCounter).toHaveText("19/1000 bytes");
    await interactionsPage.replySendButton.click();

    await expect(interactionsPage.replyModal).toBeHidden();
    await expect(
      interactionsPage
        .card(COMMENT.text)
        .getByRole("button", {
          name: /responder no privado|reply in private/i,
        }),
    ).toBeDisabled();
  });

  test("hides the comment", async ({ page }) => {
    let body: unknown;
    await page.route(`${ACTION_URL}/hide`, (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({
        json: { ok: true, data: { ...COMMENT, isHidden: true } },
      });
    });
    await interactionsPage.goto();
    await interactionsPage.toggleHidden(COMMENT.text);

    await expect(
      interactionsPage
        .card(COMMENT.text)
        .getByRole("button", { name: /^mostrar$|^show$/i }),
    ).toBeVisible();
    expect(body).toEqual({ hidden: true });
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("a private answer over 1000 bytes is refused before it is sent", async ({
    page,
  }) => {
    let requests = 0;
    await page.route(`${ACTION_URL}/reply`, (route) => {
      requests++;
      return route.abort();
    });
    await interactionsPage.goto();
    await interactionsPage.openPrivateReply(COMMENT.text);
    // 251 emojis: 251 characters, 1004 bytes.
    await interactionsPage.replyInput.fill("👍".repeat(251));

    await expect(interactionsPage.replyTooLongError).toBeVisible();
    await expect(interactionsPage.replySendButton).toBeDisabled();
    expect(requests).toBe(0);
  });

  test("a refusal of Meta keeps the answer to try again", async ({ page }) => {
    const message = "Este comentário já tem uma resposta privada.";
    await page.route(`${ACTION_URL}/reply`, (route) =>
      route.fulfill({
        status: 409,
        json: {
          ok: false,
          error: { message, code: "INSTAGRAM_REPLY_UNAVAILABLE" },
        },
      }),
    );
    await interactionsPage.goto();
    await interactionsPage.openPrivateReply(COMMENT.text);
    await interactionsPage.sendReply("Oi!");

    await expect(
      page.getByTestId("toast").filter({ hasText: message }),
    ).toBeVisible();
    await expect(interactionsPage.replyInput).toHaveValue("Oi!");
  });
});
