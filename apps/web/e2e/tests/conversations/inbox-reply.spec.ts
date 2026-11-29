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
  deviceId: DEVICE_ID,
  jid: "ana@lid",
  phone: "5511988880000",
  name: "Ana Souza",
  isGroup: false,
  lastMessageAt: "2026-03-10T13:00:00.000Z",
  lastInboundAt: "2026-03-10T13:00:00.000Z",
  lastMessage: null,
};
/** Newest first, as the API answers. */
const createMessages = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const number = count - index;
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
const MESSAGES = createMessages(30);

async function mockInbox(page: Page, status: "CONNECTED" | "LOGGED_OUT") {
  const device = createMockDevice({
    id: DEVICE_ID,
    name: "Atendimento",
    identifier: "5511999990000",
    status,
  });
  const routes: [string, unknown][] = [
    ["**/api/devices", [device]],
    ["**/api/chats/list", [CHAT]],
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

    const items = inboxPage.thread.getByTestId("chat-message");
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

  test("scrolling up loads the older messages, 20 at a time", async ({
    page,
  }) => {
    await mockInbox(page, "CONNECTED");
    const messages = createMessages(50);
    await page.route(
      `**/api/devices/${DEVICE_ID}/chats/messages`,
      (route) => {
        const { before, limit } = route.request().postDataJSON() as {
          before?: string;
          limit: number;
        };
        const start = Number(before ?? 0);
        const end = start + limit;
        return route.fulfill({
          json: {
            ok: true,
            data: {
              messages: messages.slice(start, end),
              nextBefore: end < messages.length ? String(end) : null,
            },
          },
        });
      },
    );
    await inboxPage.goto();
    await inboxPage.openChat(CHAT.name);

    const items = inboxPage.thread.getByTestId("chat-message");
    await expect(items).toHaveCount(20);
    for (const { loaded, oldest } of [
      { loaded: 40, oldest: 31 },
      { loaded: 50, oldest: 11 },
    ]) {
      await inboxPage.scrollToOldest();
      await expect(items).toHaveCount(loaded);
      // What was on screen stays there. A scroll stuck at the top would show
      // the new page, and load every other one in a row.
      await expect(
        inboxPage.thread.getByText(`Mensagem número ${oldest}`, {
          exact: true,
        }),
      ).toBeInViewport();
      await expect(items.first()).not.toBeInViewport();
    }
  });

  test("shows the device of each chat, and filters by one", async ({
    page,
  }) => {
    const devices = ["Vendas", "Suporte"].map((name) =>
      createMockDevice({ id: `e2e-${name}`, name, status: "CONNECTED" }),
    );
    await page.route("**/api/devices", (route) =>
      route.fulfill({ json: { ok: true, data: devices } }),
    );
    await page.route("**/api/chats/list", (route) => {
      const { deviceId } = route.request().postDataJSON() as {
        deviceId?: string;
      };
      const data = devices
        .filter(({ id }) => !deviceId || id === deviceId)
        .map(({ id }) => ({ ...CHAT, deviceId: id }));
      return route.fulfill({ json: { ok: true, data } });
    });
    await inboxPage.goto();

    await expect(inboxPage.chatOf("Vendas")).toBeVisible();
    await expect(inboxPage.chatOf("Suporte")).toBeVisible();
    await inboxPage.deviceFilter.selectOption({ label: "Suporte" });
    await expect(inboxPage.chatOf("Vendas")).toBeHidden();
    await expect(inboxPage.chatOf("Suporte")).toBeVisible();
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("a failed reply stays on screen, and the retry cannot send it twice", async ({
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
    await expect(inboxPage.replyInput).toHaveValue("");
    await inboxPage.retryButton.click();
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
