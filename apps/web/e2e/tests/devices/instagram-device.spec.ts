import { type Page } from "@playwright/test";
import { test, expect } from "../../fixtures/auth.fixture";
import { createMockInstagramDevice } from "../../fixtures/test-data";
import { DeviceDetailPage } from "../../pages/devices/DeviceDetail.page";
import { DevicesListPage } from "../../pages/devices/DevicesList.page";

/**
 * Registering an Instagram account, and its detail.
 *
 * Both need Meta, and the e2e backend has no Meta app. So the Instagram routes
 * and the device are answered here: no real-backend path can create one.
 */
const DEVICE = createMockInstagramDevice({
  id: "0e2e0000-0000-4000-8000-00000000b001",
  name: "Loja no Instagram",
});
const SETUP = {
  enabled: true,
  callbackUrl: "https://pingo.example.com/api/instagram/webhook",
  verifyToken: "e2e-instagram-verify-token",
  fields: ["messages", "comments", "mentions"],
};
/** Not real, but the API would accept how they look. */
const TOKEN = "fake-e2e-instagram-token-0001";
const NEW_TOKEN = "fake-e2e-instagram-token-0002";
const FORM = {
  name: DEVICE.name,
  instagramId: DEVICE.instagramId,
  token: TOKEN,
};

async function mockSetup(page: Page, overrides: Partial<typeof SETUP> = {}) {
  await page.route("**/api/instagram/setup", (route) =>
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

test.describe("Instagram Device Registration", () => {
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
    await page.route("**/api/instagram/devices", (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        json: {
          ok: true,
          data: { id: DEVICE.id, webhookSecret: "e2e-instagram-secret" },
        },
      });
    });
    await listPage.goto();
    await listPage.clickAdd();
    await listPage.chooseInstagramType();
    await expect(listPage.tokenInput).toHaveAttribute("type", "password");
    await listPage.fillInstagramForm(FORM);
    await listPage.submitCreateForm();

    await expect(listPage.secretValueField).toHaveValue("e2e-instagram-secret");
    await expect(listPage.modal).toContainText(SETUP.callbackUrl);
    await expect(listPage.modal).toContainText("mentions");
    expect(body).toEqual(FORM);

    await listPage.goToDeviceFromSecret();
    await expect(page).toHaveURL(new RegExp(`/devices/${DEVICE.id}$`));
    await expect(new DeviceDetailPage(page).setupTitle).toBeVisible();
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("an account in use shows why next to its field", async ({ page }) => {
    await mockSetup(page);
    const message = "Esta conta do Instagram já está cadastrada.";
    await page.route("**/api/instagram/devices", (route) =>
      route.fulfill({
        status: 409,
        json: {
          ok: false,
          error: { message, code: "INSTAGRAM_ALREADY_REGISTERED" },
        },
      }),
    );
    await listPage.goto();
    await listPage.clickAdd();
    await listPage.chooseInstagramType();
    await listPage.fillInstagramForm(FORM);
    await listPage.submitCreateForm();

    await expect(listPage.modal.getByText(message)).toBeVisible();
    await expect(listPage.instagramIdInput).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(listPage.tokenInput).toHaveValue(TOKEN);
  });

  test("an @username instead of the id is refused, and nothing is sent", async ({
    page,
  }) => {
    await mockSetup(page);
    let requests = 0;
    await page.route("**/api/instagram/devices", (route) => {
      requests++;
      return route.abort();
    });
    await listPage.goto();
    await listPage.clickAdd();
    await listPage.chooseInstagramType();
    await listPage.fillInstagramForm({ ...FORM, instagramId: "@loja" });
    await listPage.submitCreateForm();

    await expect(listPage.instagramIdInput).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(requests).toBe(0);
  });

  test("a server with no Instagram says so, and offers the other types", async ({
    page,
  }) => {
    await mockSetup(page, { enabled: false });
    await listPage.goto();
    await listPage.clickAdd();

    await expect(listPage.instagramDisabledText).toBeVisible();
    await expect(listPage.instagramTypeOption).toBeDisabled();
    await expect(listPage.whatsAppTypeOption).toBeEnabled();
  });
});

test.describe("Instagram Device Detail", () => {
  let detailPage: DeviceDetailPage;

  test.beforeEach(({ page }) => {
    detailPage = new DeviceDetailPage(page);
  });

  test("shows the account and saves its comment and mention webhooks", async ({
    page,
  }) => {
    await mockDevice(page);
    let body: unknown;
    await page.route(`**/api/devices/${DEVICE.id}/webhooks`, (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true, data: DEVICE } });
    });
    await detailPage.goto(DEVICE.id);

    await expect(page.getByText(`@${DEVICE.username}`)).toBeVisible();
    await expect(page.getByText(DEVICE.instagramId)).toBeVisible();
    await expect(detailPage.connectButton).toBeHidden();
    await expect(detailPage.webhookInput("onConnect")).toBeHidden();

    await detailPage.fillWebhookUrl(
      "onComment",
      "https://example.com/comments",
    );
    await expect(detailPage.webhooksSavedToast).toBeVisible({ timeout: 10000 });
    expect(body).toEqual({
      onReceive: null,
      onSend: null,
      onMessageStatus: null,
      onAlert: null,
      onComment: "https://example.com/comments",
      onMention: null,
    });
  });

  test("a new token is saved and leaves the page", async ({ page }) => {
    await mockDevice(page, {
      status: "CREDENTIALS_INVALID",
      statusReason: "auth_invalid",
    });
    let body: unknown;
    await page.route(
      `**/api/instagram/devices/${DEVICE.id}/credentials`,
      (route) => {
        body = route.request().postDataJSON();
        return route.fulfill({ json: { ok: true, data: DEVICE } });
      },
    );
    await detailPage.goto(DEVICE.id);
    await expect(detailPage.instagramAccessLostTitle).toBeVisible();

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
    await page.route(`**/api/instagram/devices/${DEVICE.id}`, (route) => {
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
