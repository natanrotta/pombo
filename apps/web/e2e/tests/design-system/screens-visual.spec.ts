import type { Page, Route } from "@playwright/test";
import { test, expect } from "../../fixtures/auth.fixture";
import { createMockDevice } from "../../fixtures/test-data";
import { waitForSettledUi } from "../../fixtures/visual";

/**
 * Visual regression for the app screens: the shell (desktop sidebar and
 * mobile bottom nav) around the device list, and the profile page, in light
 * and dark.
 *
 * The session is real, but the data is fixed: `/auth/me` and `/devices` are
 * answered here and the clock is pinned, because the seeded account is shared
 * with specs that rename it and create devices.
 *
 * A layout change is EXPECTED to fail this spec: review the diff in the HTML
 * report, then accept it with `yarn test:e2e --update-snapshots`. Not a user
 * flow, so there is no negative case (E-H4 does not apply).
 */

const NOW = new Date("2026-03-10T14:00:00.000Z");
const SCHEMES = ["light", "dark"] as const;
const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };

const USER = {
  id: "visual-user",
  name: "Ana Souza",
  email: "ana.souza@example.com",
  emailVerified: true,
  avatarUrl: null,
  language: "pt-BR",
  status: "ACTIVE",
  createdAt: "2026-01-05T12:00:00.000Z",
  updatedAt: "2026-01-05T12:00:00.000Z",
};

const DEVICES = [
  createMockDevice({
    id: "visual-device-1",
    name: "Atendimento",
    identifier: "5511988887777",
    status: "CONNECTED",
    lastConnectedAt: "2026-03-10T13:40:00.000Z",
  }),
  createMockDevice({ id: "visual-device-2", name: "Vendas" }),
];

const API_TOKENS = [
  {
    id: "visual-token",
    name: "Agente de atendimento",
    scopes: ["read", "send"],
    deviceIds: [DEVICES[0].id],
    allowedRecipients: ["5511999990000"],
    allowMediaUrls: false,
    prefix: "pgo_b57c…91fe",
    createdAt: "2026-03-01T12:00:00.000Z",
    lastUsedAt: null,
  },
];

const CHATS = [
  {
    deviceId: DEVICES[0].id,
    jid: "beatriz@lid",
    phone: "5511988880000",
    name: "Beatriz Lima",
    isGroup: false,
    lastMessageAt: "2026-03-10T13:30:00.000Z",
    lastInboundAt: "2026-03-10T13:29:00.000Z",
    lastMessage: null,
  },
  {
    deviceId: DEVICES[0].id,
    jid: "120363000000000000@g.us",
    phone: null,
    name: "Família",
    isGroup: true,
    lastMessageAt: "2026-03-10T11:00:00.000Z",
    lastInboundAt: "2026-03-10T11:00:00.000Z",
    lastMessage: null,
  },
];

/** Newest first, as the API answers. */
const MESSAGES = [
  {
    id: "visual-message-2",
    chatJid: CHATS[0].jid,
    waMessageId: "WA2",
    senderName: null,
    fromMe: true,
    type: "text",
    content: { text: "Abrimos sim, das 9h às 13h." },
    sentAt: "2026-03-10T13:30:00.000Z",
  },
  {
    id: "visual-message-1",
    chatJid: CHATS[0].jid,
    waMessageId: "WA1",
    senderName: "Beatriz Lima",
    fromMe: false,
    type: "text",
    content: { text: "Oi! Vocês abrem no sábado?" },
    sentAt: "2026-03-10T13:29:00.000Z",
  },
];

const REVIEW_MESSAGES = [
  {
    id: "visual-review-1",
    deviceId: DEVICES[0].id,
    type: "text",
    status: "HELD",
    source: "mcp",
    recipient: { jid: "ana@lid", phone: "5511988880000", name: "Ana Souza" },
    text: "Olá, Ana! Seu pedido chegou.",
    isFirstContact: true,
    failureReason: null,
    createdAt: "2026-03-10T13:50:00.000Z",
    expiresAt: "2026-03-11T13:50:00.000Z",
  },
  {
    id: "visual-review-2",
    deviceId: DEVICES[0].id,
    type: "text",
    status: "UNCERTAIN",
    source: "api",
    recipient: { jid: "ana@lid", phone: "5511988880000", name: "Ana Souza" },
    text: "Confirmando o horário de amanhã.",
    isFirstContact: false,
    failureReason: "no_confirmation",
    createdAt: "2026-03-10T12:50:00.000Z",
    expiresAt: "2026-03-11T12:50:00.000Z",
  },
];

function fulfillData(route: Route, data: unknown) {
  return route.fulfill({ json: { ok: true, data } });
}

async function useFixedData(page: Page) {
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/me", (route) => fulfillData(route, USER));
  await page.route("**/api/devices", (route) => fulfillData(route, DEVICES));
  await page.route("**/api/messages/queue", (route) =>
    fulfillData(route, { pending: 17 }),
  );
  await page.route(`**/api/devices/${DEVICES[1].id}`, (route) =>
    fulfillData(route, DEVICES[1]),
  );
  for (const list of ["connection-log", "webhook-deliveries"]) {
    await page.route(`**/api/devices/${DEVICES[1].id}/${list}`, (route) =>
      fulfillData(route, []),
    );
  }
}

async function openSettled(page: Page, path: string, heading: RegExp) {
  await page.goto(path);
  // The route guard renders the page only after `/auth/me` resolved.
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  await waitForSettledUi(page);
}

// The mascot blinks, looks around and naps on timers: hold it still.
test.use({ contextOptions: { reducedMotion: "reduce" } });

for (const scheme of SCHEMES) {
  test.describe(`Auth screen — ${scheme}`, () => {
    // Signed out, and with the locale pinned: the sign-in page is public.
    test.use({
      colorScheme: scheme,
      viewport: DESKTOP,
      storageState: { cookies: [], origins: [] },
      locale: "pt-BR",
    });

    test("the sign-in screen matches its baseline", async ({ page }) => {
      await page.goto("/sign-in");
      await expect(
        page.getByRole("heading", { name: /acesse sua conta/i }),
      ).toBeVisible();
      await waitForSettledUi(page);

      await expect(page).toHaveScreenshot(`sign-in-${scheme}.png`, {
        // Google renders its own button in an iframe — not ours to pin.
        mask: [page.getByTestId("google-signin")],
      });
    });
  });

  test.describe(`App screens — ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: DESKTOP });

    test.beforeEach(async ({ page }) => {
      await useFixedData(page);
    });

    test("the shell around the device list matches its baseline", async ({ page }) => {
      await openSettled(page, "/devices", /^dispositivos$/i);
      await expect(page.getByText("Atendimento")).toBeVisible();
      await expect(page).toHaveScreenshot(`devices-${scheme}.png`);
    });

    test("the device detail shows every webhook field at once and matches its baseline", async ({
      page,
    }) => {
      await openSettled(page, `/devices/${DEVICES[1].id}`, /^vendas$/i);

      // No scrolling to reach the webhook fields or their save button. The page
      // scrolls inside its frame, so the document alone would not show it.
      await expect(
        page.getByTestId("device-webhooks").getByTestId("save-button"),
      ).toBeInViewport({ ratio: 1 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await expect(page).toHaveScreenshot(`device-detail-${scheme}.png`);
    });

    test("the sandbox matches its baseline", async ({ page }) => {
      await openSettled(page, "/sandbox", /^sandbox$/i);
      await expect(page.getByTestId("sandbox-queue")).toBeVisible();
      await expect(page).toHaveScreenshot(`sandbox-${scheme}.png`);
    });

    test("the api screen matches its baseline", async ({ page }) => {
      // The tokens of the e2e account depend on the specs that ran before.
      await page.route("**/api/account/api-tokens", (route) =>
        fulfillData(route, API_TOKENS),
      );
      await openSettled(page, "/api", /^api e mcp$/i);
      await expect(page.getByTestId("api-token")).toBeVisible();
      await expect(page).toHaveScreenshot(`api-${scheme}.png`);
    });

    test("the inbox matches its baseline", async ({ page }) => {
      const chats = `**/api/devices/${DEVICES[0].id}/chats`;
      await page.route("**/api/chats/list", (route) =>
        fulfillData(route, CHATS),
      );
      await page.route(`${chats}/messages`, (route) =>
        fulfillData(route, { messages: MESSAGES, nextBefore: null }),
      );
      await openSettled(page, "/inbox", /^conversas$/i);
      await page.getByRole("button", { name: "Beatriz Lima" }).click();
      await expect(
        page.getByRole("log").getByText("Abrimos sim, das 9h às 13h."),
      ).toBeVisible();
      await waitForSettledUi(page);
      await expect(page).toHaveScreenshot(`inbox-${scheme}.png`);
    });

    test("the approvals match their baseline", async ({ page }) => {
      await page.route("**/api/messages/review", (route) =>
        fulfillData(route, REVIEW_MESSAGES),
      );
      await openSettled(page, "/approvals", /^aprovações$/i);
      await expect(page.getByTestId("review-message")).toHaveCount(2);
      await expect(page).toHaveScreenshot(`approvals-${scheme}.png`);
    });

    test("the profile page matches its baseline", async ({ page }) => {
      await openSettled(page, "/perfil", /^perfil$/i);
      await expect(page).toHaveScreenshot(`profile-${scheme}.png`);
    });

    test.describe("mobile", () => {
      test.use({ viewport: MOBILE });

      test("the bottom-nav shell matches its baseline", async ({ page }) => {
        await openSettled(page, "/devices", /^dispositivos$/i);
        await expect(
          page.getByRole("navigation", { name: /navegação principal/i }),
        ).toBeVisible();
        await expect(page).toHaveScreenshot(`devices-mobile-${scheme}.png`);
      });
    });
  });
}
