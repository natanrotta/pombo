import { type Page } from "@playwright/test";
import { test, expect } from "../../fixtures/auth.fixture";
import { createMockOfficialDevice } from "../../fixtures/test-data";
import { DeviceDetailPage } from "../../pages/devices/DeviceDetail.page";
import { DevicesListPage } from "../../pages/devices/DevicesList.page";

/**
 * Registering an official device, and its detail.
 *
 * Both need Meta, and the e2e backend has no Meta app. So the official routes
 * and the device are answered here: no real-backend path can create one.
 */
const DEVICE = createMockOfficialDevice({
  id: "0e2e0000-0000-4000-8000-000000000001",
  name: "Loja Oficial",
});
const SETUP = {
  enabled: true,
  callbackUrl: "https://pingo.example.com/api/official/webhook",
  verifyToken: "e2e-verify-token",
  fields: ["messages", "message_template_status_update"],
};
/** Not real, but the API would accept how they look. */
const TOKEN = "fake-e2e-meta-token-0001";
const NEW_TOKEN = "fake-e2e-meta-token-0002";
const FORM = {
  name: DEVICE.name,
  token: TOKEN,
  wabaId: DEVICE.wabaId,
  phoneId: DEVICE.phoneNumberId,
};

async function mockSetup(page: Page, overrides: Partial<typeof SETUP> = {}) {
  await page.route("**/api/official/setup", (route) =>
    route.fulfill({ json: { ok: true, data: { ...SETUP, ...overrides } } }),
  );
}

async function mockDevice(
  page: Page,
  overrides: Partial<Record<keyof typeof DEVICE, unknown>> = {},
) {
  const device = { ...DEVICE, ...overrides };
  await page.route(`**/api/devices/${DEVICE.id}`, (route) =>
    route.fulfill({ json: { ok: true, data: device } }),
  );
  await page.route(`**/api/devices/${DEVICE.id}/webhook-deliveries`, (route) =>
    route.fulfill({ json: { ok: true, data: [] } }),
  );
  return device;
}

test.describe("Official Device Registration", () => {
  let listPage: DevicesListPage;

  test.beforeEach(({ page }) => {
    listPage = new DevicesListPage(page);
  });

  test("registers it, then shows the secret once and the steps at Meta", async ({
    page,
  }) => {
    await mockSetup(page);
    await mockDevice(page, { status: "PENDING_WEBHOOK", firstWebhookAt: null });
    let body: unknown;
    await page.route("**/api/official/devices", (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        json: {
          ok: true,
          data: { id: DEVICE.id, webhookSecret: "e2e-webhook-secret" },
        },
      });
    });
    await listPage.goto();
    await listPage.clickAdd();
    await listPage.chooseOfficialType();
    await expect(listPage.tokenInput).toHaveAttribute("type", "password");
    await listPage.fillOfficialForm(FORM);
    await listPage.submitCreateForm();

    await expect(listPage.secretValueField).toHaveValue("e2e-webhook-secret");
    await expect(listPage.modal).toContainText(SETUP.callbackUrl);
    await expect(listPage.modal).toContainText(SETUP.verifyToken);
    await expect(listPage.tokenInput).toBeHidden();
    expect(body).toEqual({
      name: FORM.name,
      token: FORM.token,
      businessId: FORM.wabaId,
      phoneId: FORM.phoneId,
    });

    await listPage.goToDeviceFromSecret();
    await expect(page).toHaveURL(new RegExp(`/devices/${DEVICE.id}$`));
    await expect(new DeviceDetailPage(page).setupTitle).toBeVisible();
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("a refused token shows why next to its field, and keeps the form", async ({
    page,
  }) => {
    await mockSetup(page);
    const message = "A Meta não aceitou este token.";
    await page.route("**/api/official/devices", (route) =>
      route.fulfill({
        status: 422,
        json: {
          ok: false,
          error: { message, code: "OFFICIAL_TOKEN_INVALID" },
        },
      }),
    );
    await listPage.goto();
    await listPage.clickAdd();
    await listPage.chooseOfficialType();
    await listPage.fillOfficialForm(FORM);
    await listPage.submitCreateForm();

    await expect(listPage.modal.getByText(message)).toBeVisible();
    await expect(listPage.tokenInput).toHaveAttribute("aria-invalid", "true");
    await expect(listPage.wabaIdInput).toHaveValue(FORM.wabaId);
  });

  test("a token that is too short shows why, and nothing is sent", async ({
    page,
  }) => {
    await mockSetup(page);
    let requests = 0;
    await page.route("**/api/official/devices", (route) => {
      requests++;
      return route.abort();
    });
    await listPage.goto();
    await listPage.clickAdd();
    await listPage.chooseOfficialType();
    await listPage.fillOfficialForm({ ...FORM, token: "short" });
    await listPage.submitCreateForm();

    await expect(listPage.tokenFormatError).toBeVisible();
    await expect(listPage.tokenInput).toHaveAttribute("aria-invalid", "true");
    expect(requests).toBe(0);
  });

  test("a server with no Meta app says so, and only offers the other type", async ({
    page,
  }) => {
    await mockSetup(page, { enabled: false });
    await listPage.goto();
    await listPage.clickAdd();

    await expect(listPage.officialDisabledText).toBeVisible();
    await expect(listPage.officialTypeOption).toBeDisabled();
    await expect(listPage.whatsAppTypeOption).toBeEnabled();
  });
});

test.describe("Official Device Detail", () => {
  let detailPage: DeviceDetailPage;

  test.beforeEach(({ page }) => {
    detailPage = new DeviceDetailPage(page);
  });

  test("shows its data and only the webhooks it has, and no session", async ({
    page,
  }) => {
    await mockDevice(page);
    let body: unknown;
    await page.route(`**/api/devices/${DEVICE.id}/webhooks`, (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true, data: DEVICE } });
    });
    await detailPage.goto(DEVICE.id);

    await expect(page.getByText(DEVICE.displayPhoneNumber)).toBeVisible();
    await expect(page.getByText(DEVICE.wabaId)).toBeVisible();
    await expect(detailPage.connectButton).toBeHidden();
    await expect(detailPage.disconnectButton).toBeHidden();
    await expect(detailPage.webhookInput("onConnect")).toBeHidden();

    await detailPage.fillWebhookUrl(
      "onMessageStatus",
      "https://example.com/statuses",
    );
    await expect(detailPage.webhooksSavedToast).toBeVisible({ timeout: 10000 });
    expect(body).toEqual({
      onReceive: null,
      onSend: null,
      onMessageStatus: "https://example.com/statuses",
    });
  });

  test("saves the notification of the chats that wait for an answer", async ({
    page,
  }) => {
    await mockDevice(page);
    let body: unknown;
    await page.route(`**/api/devices/${DEVICE.id}/webhooks`, (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true, data: DEVICE } });
    });
    await detailPage.goto(DEVICE.id);
    await expect(detailPage.waitingSection).toContainText(/24 (horas|hours)/);

    await detailPage.waitingUrlInput.fill("https://example.com/waiting");
    await detailPage.waitingMaxChatsInput.fill("3");
    await detailPage.waitingSaveButton.click();

    await expect(detailPage.waitingSavedToast).toBeVisible();
    expect(body).toEqual({
      onWaiting: "https://example.com/waiting",
      waiting: { ...DEVICE.waiting, maxChats: 3 },
    });
  });

  test("a new token is saved and leaves the page", async ({ page }) => {
    await mockDevice(page, {
      status: "CREDENTIALS_INVALID",
      statusReason: "auth_invalid",
    });
    let body: unknown;
    await page.route(
      `**/api/official/devices/${DEVICE.id}/credentials`,
      (route) => {
        body = route.request().postDataJSON();
        return route.fulfill({ json: { ok: true, data: DEVICE } });
      },
    );
    await detailPage.goto(DEVICE.id);
    await expect(detailPage.accessLostTitle).toBeVisible();

    await detailPage.newTokenInput.fill(NEW_TOKEN);
    await detailPage.replaceTokenButton.click();

    await expect(detailPage.tokenReplacedToast).toBeVisible();
    await expect(detailPage.newTokenInput).toHaveValue("");
    expect(body).toEqual({ token: NEW_TOKEN });
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("a failed delete stays on the page", async ({ page }) => {
    await mockDevice(page);
    let method: string | undefined;
    await page.route(`**/api/official/devices/${DEVICE.id}`, (route) => {
      method = route.request().method();
      return route.fulfill({
        status: 502,
        json: {
          ok: false,
          error: { message: "Meta fora do ar", code: "META_UNAVAILABLE" },
        },
      });
    });
    await detailPage.goto(DEVICE.id);
    await detailPage.clickDelete();
    await detailPage.confirmDelete();

    await expect(
      page.getByTestId("toast").filter({ hasText: "Meta fora do ar" }),
    ).toBeVisible();
    expect(method).toBe("DELETE");
    await expect(page).toHaveURL(new RegExp(`/devices/${DEVICE.id}$`));
  });
});
