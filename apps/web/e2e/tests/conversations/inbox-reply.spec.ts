import { type Page } from "@playwright/test";
import { test, expect } from "../../fixtures/auth.fixture";
import { createMockDevice } from "../../fixtures/test-data";
import { InboxPage } from "../../pages/conversations/InboxPage.page";

/**
 * Reading and answering a conversation.
 *
 * Only the connector writes chats and messages, and the e2e stack runs without
 * it (`WHATSAPP_ENABLED=false`). So the device, its chat and the send are
 * answered here: no real-backend path can create them.
 */
const DEVICE_ID = "e2e-inbox-device";
const CHAT = {
  jid: "ana@lid",
  phone: "5511988880000",
  name: "Ana Souza",
  isGroup: false,
  lastMessageAt: "2026-03-10T13:00:00.000Z",
  lastInboundAt: "2026-03-10T13:00:00.000Z",
};
/** Newest first, as the API answers. */
const MESSAGES = Array.from({ length: 30 }, (_, index) => {
  const number = 30 - index;
  return {
    id: `message-${number}`,
    chatJid: CHAT.jid,
    waMessageId: `WA${number}`,
    senderName: CHAT.name,
    fromMe: false,
    status: null,
    type: "text",
    content: { text: `Mensagem número ${number}` },
    sentAt: new Date(Date.UTC(2026, 2, 10, 12, number)).toISOString(),
  };
});

async function mockInbox(page: Page, status: "CONNECTED" | "LOGGED_OUT") {
  const device = createMockDevice({
    id: DEVICE_ID,
    name: "Atendimento",
    identifier: "5511999990000",
    status,
  });
  const routes: [string, unknown][] = [
    ["**/api/devices", [device]],
    [`**/api/devices/${DEVICE_ID}/chats/list`, [CHAT]],
    [
      `**/api/devices/${DEVICE_ID}/chats/messages`,
      { messages: MESSAGES, nextBefore: null },
    ],
  ];
  for (const [url, data] of routes) {
    await page.route(url, (route) =>
      route.fulfill({ json: { ok: true, data } }),
    );
  }
}

test.describe("Inbox Reply", () => {
  let inboxPage: InboxPage;

  test.beforeEach(({ page }) => {
    inboxPage = new InboxPage(page);
  });

  test("opens at the newest message, in reading order", async ({ page }) => {
    await mockInbox(page, "CONNECTED");
    await inboxPage.goto();
    await inboxPage.openChat(CHAT.name);

    const items = inboxPage.thread.getByRole("listitem");
    await expect(items).toHaveCount(MESSAGES.length);
    await expect(items).toContainText(
      [...MESSAGES].reverse().map((message) => message.content.text),
    );
    await expect(
      inboxPage.thread.getByText("Mensagem número 30"),
    ).toBeInViewport();
    await expect(
      inboxPage.thread.getByText("Mensagem número 1", { exact: true }),
    ).not.toBeInViewport();
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("a failed reply keeps its text, and the retry cannot send it twice", async ({
    page,
  }) => {
    await mockInbox(page, "CONNECTED");
    await page.route("**/api/messages/reply-1", (route) =>
      route.fulfill({
        json: {
          ok: true,
          data: {
            messageId: "reply-1",
            status: "PENDING",
            failureReason: null,
          },
        },
      }),
    );
    const keys: (string | undefined)[] = [];
    await page.route(
      `**/api/devices/${DEVICE_ID}/messages/chat`,
      async (route) => {
        keys.push(route.request().headers()["idempotency-key"]);
        // As when the answer is lost on the way: it may have been accepted.
        if (keys.length === 1) return route.abort("connectionreset");
        return route.fulfill({
          status: 202,
          json: {
            ok: true,
            data: {
              messageId: "reply-1",
              status: "PENDING",
              recipient: { jid: CHAT.jid, phone: CHAT.phone, name: CHAT.name },
            },
          },
        });
      },
    );
    await inboxPage.goto();
    await inboxPage.openChat(CHAT.name);

    await inboxPage.reply("Abrimos às 9h");
    await expect.poll(() => keys.length).toBe(1);
    await expect(inboxPage.sendButton).toBeEnabled();
    await expect(inboxPage.replyInput).toHaveValue("Abrimos às 9h");

    await inboxPage.sendButton.click();
    await expect(inboxPage.replyInput).toHaveValue("");
    const sent = inboxPage.thread
      .getByRole("listitem")
      .filter({ hasText: "Abrimos às 9h" });
    await expect(
      sent.getByRole("img", { name: /pendente|pending/i }),
    ).toBeVisible();

    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  test("a number that was unlinked cannot send, and says so", async ({
    page,
  }) => {
    await mockInbox(page, "LOGGED_OUT");
    await inboxPage.goto();
    await inboxPage.openChat(CHAT.name);

    await expect(inboxPage.blockedNotice).toBeVisible();
    await inboxPage.replyInput.fill("oi");
    await expect(inboxPage.sendButton).toBeDisabled();
  });
});
