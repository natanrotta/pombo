import { test, expect } from "../../fixtures/auth.fixture";
import {
  apiTokenApi,
  deviceApi,
  messageApi,
  publicApi,
} from "../../fixtures/api-client";
import { createUniqueDevice, uniqueName } from "../../fixtures/test-data";
import { ApprovalsPage } from "../../pages/messaging/ApprovalsPage.page";

/** An agent's send waits for a person. All real, up to the queue: with no
 *  connector in the e2e stack, nothing is ever sent. */
test.describe("Approval Review", () => {
  let approvalsPage: ApprovalsPage;
  let deviceId: string | null = null;
  let tokenId: string | null = null;
  let messageId: string;
  let text: string;

  test.beforeEach(async ({ page }) => {
    const device = await deviceApi.create(createUniqueDevice().name);
    deviceId = device.id;
    await deviceApi.requireApproval(device.id);
    const { token, apiToken } = await apiTokenApi.create(
      uniqueName("E2E Agent"),
      device.id,
    );
    tokenId = apiToken.id;
    text = uniqueName("Olá do agente");
    ({ messageId } = await publicApi.sendText(
      token,
      device.id,
      "5511999990000",
      text,
    ));

    approvalsPage = new ApprovalsPage(page);
    await approvalsPage.goto();
  });

  test.afterEach(async () => {
    try {
      // Its messages go with it.
      if (deviceId) await deviceApi.delete(deviceId);
    } catch {
      // Best-effort cleanup — never fail the test on cleanup.
    }
    try {
      if (tokenId) await apiTokenApi.revoke(tokenId);
    } catch {
      // Best-effort cleanup — never fail the test on cleanup.
    }
    deviceId = null;
    tokenId = null;
  });

  test("shows who gets the message, and approving puts it in the queue", async ({
    page,
  }) => {
    const card = approvalsPage.cardByText(text);
    await expect(card).toContainText("+55 (11) 99999-0000");
    await expect(card).toContainText(/primeiro contato|first contact/i);
    expect((await messageApi.status(messageId)).status).toBe("HELD");

    await approvalsPage.approve(text);

    await expect(
      page
        .getByTestId("toast")
        .filter({ hasText: /mensagem está na fila|message is in the queue/i }),
    ).toBeVisible();
    await expect(card).not.toBeVisible();
    expect((await messageApi.status(messageId)).status).toBe("PENDING");
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("a rejected message leaves the list and never enters the queue", async ({
    page,
  }) => {
    await approvalsPage.reject(text);

    await expect(
      page
        .getByTestId("toast")
        .filter({ hasText: /mensagem recusada|message rejected/i }),
    ).toBeVisible();
    await expect(approvalsPage.cardByText(text)).not.toBeVisible();
    expect(await messageApi.status(messageId)).toMatchObject({
      status: "FAILED",
      failureReason: "rejected",
    });
  });
});
