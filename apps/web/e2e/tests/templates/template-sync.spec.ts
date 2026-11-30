import { type Page } from "@playwright/test";
import { test, expect } from "../../fixtures/auth.fixture";
import {
  createMockDevice,
  createMockOfficialDevice,
  createMockTemplate,
} from "../../fixtures/test-data";
import { TemplatesPage } from "../../pages/templates/TemplatesPage.page";

/**
 * The templates of an official device.
 *
 * They come from Meta, and the e2e backend has no Meta app. So the device, its
 * templates and the import are answered here: no real-backend path can create
 * them.
 */
const DEVICE = createMockOfficialDevice({
  id: "0e2e0000-0000-4000-8000-000000000005",
  name: "Loja",
});
const TEMPLATES = [
  createMockTemplate({ id: "t1", name: "pedido_enviado" }),
  createMockTemplate({
    id: "t2",
    name: "summer_sale",
    language: "en_US",
    category: "MARKETING",
    status: "PAUSED",
    canSend: false,
    body: "Our summer sale started.",
    variables: [],
  }),
];
const createSync = (overrides: Record<string, unknown> = {}) => ({
  status: "DONE",
  savedTemplates: TEMPLATES.length,
  errorReason: null,
  startedAt: "2026-03-10T12:00:00.000Z",
  finishedAt: "2026-03-10T12:01:00.000Z",
  ...overrides,
});

const devicePath = `**/api/official/devices/${DEVICE.id}`;

async function mockTemplates(page: Page, sync: unknown) {
  await page.route("**/api/devices", (route) =>
    route.fulfill({
      json: {
        ok: true,
        data: [createMockDevice({ id: "other", name: "Vendas" }), DEVICE],
      },
    }),
  );
  await page.route(`${devicePath}/templates`, (route) =>
    route.fulfill({ json: { ok: true, data: { templates: TEMPLATES, sync } } }),
  );
}

test.describe("Template Sync", () => {
  let templatesPage: TemplatesPage;

  test.beforeEach(({ page }) => {
    templatesPage = new TemplatesPage(page);
  });

  test("searches and filters the templates of the official device", async ({
    page,
  }) => {
    await mockTemplates(page, createSync());
    await templatesPage.goto(DEVICE.id);

    await expect(templatesPage.pageTitle).toBeVisible();
    await expect(templatesPage.deviceSelect).toHaveValue(DEVICE.id);
    await expect(templatesPage.template("summer_sale")).toBeVisible();

    await templatesPage.filterBy("status", "APPROVED");
    await expect(templatesPage.template("summer_sale")).toBeHidden();
    await expect(templatesPage.template("pedido_enviado")).toBeVisible();

    await templatesPage.filterBy("language", "en_US");
    await expect(templatesPage.noResultsState).toBeVisible();

    await templatesPage.filterBy("status", "");
    await expect(templatesPage.template("summer_sale")).toBeVisible();
    await templatesPage.search("pedido");
    await expect(templatesPage.noResultsState).toBeVisible();
  });

  test("imports from Meta, and follows it until the end", async ({ page }) => {
    await mockTemplates(page, null);
    const running = createSync({
      status: "RUNNING",
      savedTemplates: 120,
      finishedAt: null,
    });
    let reads = 0;
    await page.route(`${devicePath}/templates/sync`, async (route) => {
      await page.route(`${devicePath}/templates`, (read) => {
        reads += 1;
        const isRunning = reads < 3;
        return read.fulfill({
          json: {
            ok: true,
            data: {
              templates: isRunning
                ? TEMPLATES
                : [createMockTemplate({ id: "t3", name: "novo_modelo" })],
              sync: isRunning ? running : createSync(),
            },
          },
        });
      });
      return route.fulfill({ status: 202, json: { ok: true, data: running } });
    });
    await templatesPage.goto();

    await templatesPage.syncButton.click();

    await expect(templatesPage.progress(120)).toBeVisible();
    await expect(templatesPage.template("novo_modelo")).toBeVisible({
      timeout: 15000,
    });
    await expect(templatesPage.progress(120)).toBeHidden();
    await expect(templatesPage.syncButton).toBeEnabled();
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("a failed import says why and keeps the templates", async ({ page }) => {
    await mockTemplates(
      page,
      createSync({ status: "FAILED", errorReason: "auth_invalid" }),
    );
    await templatesPage.goto();

    await expect(templatesPage.syncFailedTitle).toBeVisible();
    await expect(
      page.getByText(/o acesso à meta expirou|the access to meta expired/i),
    ).toBeVisible();
    await expect(templatesPage.template("pedido_enviado")).toBeVisible();
  });

  test("with no official device, it says so and leads to the devices", async ({
    page,
  }) => {
    await page.route("**/api/devices", (route) =>
      route.fulfill({
        json: {
          ok: true,
          data: [createMockDevice({ id: "other", name: "Vendas" })],
        },
      }),
    );
    await templatesPage.goto();

    await expect(templatesPage.noDeviceState).toBeVisible();
    await templatesPage.goToDevicesButton.click();
    await expect(page).toHaveURL(/\/devices$/);
  });
});
