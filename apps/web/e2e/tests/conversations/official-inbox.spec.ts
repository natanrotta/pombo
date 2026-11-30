import { type Page } from "@playwright/test";
import { test, expect } from "../../fixtures/auth.fixture";
import {
  createMockChat,
  createMockMessage,
  createMockMessagesPage,
  createMockOfficialDevice,
  createMockTemplate,
} from "../../fixtures/test-data";
import { InboxPage } from "../../pages/conversations/InboxPage.page";

/**
 * Answering an official conversation: the 24 h window, files, templates and
 * what failed.
 *
 * Meta writes these chats, and the e2e backend has no Meta app. So the device,
 * its chat and the sends are answered here: no real-backend path can create
 * them.
 */
const DEVICE = createMockOfficialDevice({
  id: "0e2e0000-0000-4000-8000-000000000002",
  name: "Loja Oficial",
});
const CHAT = createMockChat({
  id: "0e2e0000-0000-4000-8000-000000000003",
  deviceId: DEVICE.id,
  type: "WHATSAPP_OFFICIAL",
  jid: null,
  unreadCount: 3,
});
const INBOUND = createMockMessage({
  id: "message-1",
  chatId: CHAT.id,
  chatJid: null,
  content: { text: "Meu pedido já saiu?" },
});
// A send carries these, so they look like the real ones.
const TEMPLATE_ID = "0e2e0000-0000-4000-8000-000000000004";
const MEDIA_ID = "100000000000001";
const MINUTE_MS = 60_000;
const minutesFromNow = (minutes: number) =>
  new Date(Date.now() + minutes * MINUTE_MS).toISOString();

interface SendBody {
  to: unknown;
  message: { type: string; text?: string };
}

/**
 * Answers like the API: what it accepts is in the chat at once, before the
 * answer. Returns the sends, in order.
 */
async function mockOfficialChat(
  page: Page,
  {
    windowClosesAt,
    messages = [INBOUND],
  }: {
    windowClosesAt: string | null;
    messages?: unknown[];
  },
) {
  const sends: { body: SendBody; key: string | undefined }[] = [];
  const stored = [...messages];
  const data: [string, () => unknown][] = [
    ["**/api/devices", () => [DEVICE]],
    ["**/api/chats/list", () => [{ ...CHAT, windowClosesAt }]],
    [
      `**/api/devices/${DEVICE.id}/chats/messages`,
      () => createMockMessagesPage(stored, { windowClosesAt }),
    ],
    [
      `**/api/official/devices/${DEVICE.id}/templates`,
      () => ({
        templates: [
          createMockTemplate({ id: TEMPLATE_ID, name: "pedido_enviado" }),
        ],
        sync: null,
      }),
    ],
  ];
  for (const [url, answer] of data) {
    await page.route(url, (route) =>
      route.fulfill({ json: { ok: true, data: answer() } }),
    );
  }
  await page.route(
    `**/api/official/devices/${DEVICE.id}/messages`,
    async (route) => {
      const body = route.request().postDataJSON() as SendBody;
      sends.push({ body, key: route.request().headers()["idempotency-key"] });
      const messageId = `sent-${sends.length}`;
      stored.unshift(
        createMockMessage({
          id: messageId,
          chatId: CHAT.id,
          chatJid: null,
          fromMe: true,
          status: "SERVER_ACK",
          type: body.message.type,
          content: { text: body.message.text ?? "Enviado" },
          sentAt: new Date().toISOString(),
        }),
      );
      // Longer than a poll of the conversation: it must not show it twice.
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      return route.fulfill({
        status: 202,
        json: {
          ok: true,
          data: { messageId, chatId: CHAT.id, status: "PENDING" },
        },
      });
    },
  );
  return sends;
}

test.describe("Official Inbox", () => {
  let inboxPage: InboxPage;

  test.beforeEach(({ page }) => {
    inboxPage = new InboxPage(page);
  });

  test("with the window open, a reply is shown once, from the first moment", async ({
    page,
  }) => {
    const sends = await mockOfficialChat(page, {
      windowClosesAt: minutesFromNow(600),
    });
    await inboxPage.goto();
    await expect(
      page.getByText(/3 mensagens não lidas|3 unread messages/i),
    ).toBeAttached();
    await inboxPage.openChat(CHAT.name);
    await expect(inboxPage.windowTimer).toContainText(/9h \d+min/);

    await inboxPage.reply("Saiu hoje cedo");
    const sent = inboxPage.messageWith("Saiu hoje cedo");
    await expect(
      sent.getByRole("img", { name: /pendente|pending/i }),
    ).toBeVisible();
    await expect(
      sent.getByRole("img", { name: /^enviada$|^sent$/i }),
    ).toBeVisible({ timeout: 15000 });
    await expect(sent).toHaveCount(1);
    expect(sends).toHaveLength(1);
    expect(sends[0].key).toBeTruthy();
    expect(sends[0].body).toEqual({
      to: { chatId: CHAT.id },
      message: { type: "text", text: "Saiu hoje cedo" },
    });
  });

  test("uploads a file as it is, and sends it with its caption", async ({
    page,
  }) => {
    const sends = await mockOfficialChat(page, {
      windowClosesAt: minutesFromNow(600),
    });
    let upload: { headers: Record<string, string>; body: string } | undefined;
    await page.route(`**/api/official/devices/${DEVICE.id}/media`, (route) => {
      const request = route.request();
      upload = {
        headers: request.headers(),
        body: request.postData() ?? "",
      };
      return route.fulfill({
        status: 201,
        json: {
          ok: true,
          data: {
            mediaId: MEDIA_ID,
            type: "document",
            mimeType: "application/pdf",
            fileName: "nota março.pdf",
            sizeBytes: 11,
          },
        },
      });
    });
    await inboxPage.goto();
    await inboxPage.openChat(CHAT.name);
    await inboxPage.attach({
      name: "nota março.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("pdf content"),
    });
    await expect(page.getByText("nota março.pdf")).toBeVisible();
    await inboxPage.reply("Sua nota");

    await expect(inboxPage.messageWith("nota março.pdf")).toBeVisible();
    expect(upload?.body).toBe("pdf content");
    expect(upload?.headers["content-type"]).toBe("application/pdf");
    expect(upload?.headers["x-file-name"]).toBe("nota%20mar%C3%A7o.pdf");
    await expect.poll(() => sends.length).toBe(1);
    expect(sends[0].body.message).toEqual({
      type: "document",
      media: { mediaId: MEDIA_ID },
      fileName: "nota março.pdf",
      caption: "Sua nota",
    });
  });

  test("an upload can be cancelled", async ({ page }) => {
    await mockOfficialChat(page, { windowClosesAt: minutesFromNow(600) });
    // It never answers: only the person can end it.
    await page.route(
      `**/api/official/devices/${DEVICE.id}/media`,
      () => undefined,
    );
    await inboxPage.goto();
    await inboxPage.openChat(CHAT.name);
    await inboxPage.attach({
      name: "foto.png",
      mimeType: "image/png",
      buffer: Buffer.from("png"),
    });
    await expect(inboxPage.uploadProgress).toBeVisible();
    await expect(inboxPage.sendButton).toBeDisabled();

    await inboxPage.cancelUploadButton.click();
    await expect(page.getByText("foto.png")).toBeHidden();
    await expect(page.getByTestId("toast")).toBeHidden();
  });

  test("the window closes on time by itself, and a template can still be sent", async ({
    page,
  }) => {
    await page.clock.install();
    const sends = await mockOfficialChat(page, {
      windowClosesAt: minutesFromNow(30),
    });
    await inboxPage.goto();
    await inboxPage.openChat(CHAT.name);
    await expect(inboxPage.windowTimer).toContainText(/(29|30) min/);
    await inboxPage.replyInput.fill("rascunho");

    // No answer after this one can tell the time: the page has to know it.
    await page.route(`**/api/devices/${DEVICE.id}/chats/messages`, (route) =>
      route.abort(),
    );
    await page.route("**/api/chats/list", (route) => route.abort());
    await page.clock.fastForward(31 * MINUTE_MS);
    await expect(inboxPage.windowClosedTitle).toBeVisible();
    await expect(inboxPage.replyInput).toBeDisabled();
    await expect(inboxPage.replyInput).toHaveValue("rascunho");
    await expect(inboxPage.attachButton).toBeDisabled();

    await page
      .getByTestId("notice")
      .filter({ has: inboxPage.windowClosedTitle })
      .getByRole("button", { name: /escolher modelo|choose a template/i })
      .click();
    await inboxPage.chooseTemplate("pedido_enviado");
    await inboxPage.fillTemplateVariable(/^(texto|text): 1$/i, "Ana");
    await expect(
      inboxPage.templateModal.getByText("Oi Ana, seu pedido saiu."),
    ).toBeVisible();
    await inboxPage.sendTemplateButton.click();

    await expect(
      inboxPage.messageWith("Oi Ana, seu pedido saiu."),
    ).toBeVisible();
    await expect.poll(() => sends.length).toBe(1);
    expect(sends[0].body.message).toEqual({
      type: "template",
      templateId: TEMPLATE_ID,
      variables: { "body.1": "Ana" },
    });
  });

  // ── Negative path ──────────────────────────────────────────────────────
  test("a message that failed says why, and its button opens the templates", async ({
    page,
  }) => {
    await mockOfficialChat(page, {
      windowClosesAt: minutesFromNow(-10),
      messages: [
        createMockMessage({
          id: "message-2",
          chatId: CHAT.id,
          fromMe: true,
          status: "FAILED",
          content: { text: "Chegou aí?" },
          error: {
            reason: "window_closed",
            code: 131047,
            details: "Re-engagement message",
            action: "choose_template",
          },
        }),
        INBOUND,
      ],
    });
    await inboxPage.goto();
    await inboxPage.openChat(CHAT.name);

    const failed = inboxPage.messageWith("Chegou aí?");
    await expect(failed).toContainText(
      /a janela de 24h fechou|the 24-hour window has closed/i,
    );
    await expect(failed.getByText("Re-engagement message")).toBeHidden();
    await failed.getByText(/^detalhes técnicos$|^technical details$/i).click();
    await expect(failed.getByText(/131047/)).toBeVisible();

    await failed
      .getByRole("button", { name: /escolher modelo|choose a template/i })
      .click();
    await expect(
      inboxPage.templateModal.getByRole("button", { name: "pedido_enviado" }),
    ).toBeVisible();
  });
});
