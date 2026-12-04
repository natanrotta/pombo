import { createHmac, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { container } from "tsyringe";

/** The settings have to be there before anything reads them. */
const { SECRET, VERIFY } = vi.hoisted(() => {
  const values = {
    SECRET: "the-secret-of-the-meta-app",
    VERIFY: "the-verify-token-of-the-app-for-specs",
  };
  Object.assign(process.env, {
    WHATSAPP_OFFICIAL_ENABLED: "true",
    META_APP_ID: "777",
    META_APP_SECRET: values.SECRET,
    META_WEBHOOK_VERIFY_TOKEN: values.VERIFY,
    OFFICIAL_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  });
  return values;
});

import { env } from "@core/config";
import "@core/container";
import { DI_TOKENS } from "@core/container/tokens";
import { prisma } from "@core/database/prisma/prisma-client";
import { app } from "@core/http";
import { startQueues } from "@core/service/background/queues";
import type { IDeviceEventsListener } from "@modules/events/domain/provider/device-events-listener.interface";
import { runQueueMaintenance } from "@modules/queues/infrastructure/job/queues.job";
import {
  RegisterOfficialDeviceUseCase,
  UpdateOfficialCredentialsUseCase,
} from "@modules/whatsapp-official/application/use-case/devices";
import {
  SendOfficialMessageUseCase,
  type SendOfficialMessageInput,
} from "@modules/whatsapp-official/application/use-case/messages";
import {
  ListTemplatesUseCase,
  SyncAccountTemplatesUseCase,
} from "@modules/whatsapp-official/application/use-case/templates";
import { FakeWebhookSender } from "@modules/webhooks/test/fake-webhook-sender";
import type { IQueueProvider } from "@shared/provider/queue-provider.interface";
import { noTestDatabase } from "@test/database";

type Answer = { status?: number; body: unknown } | "hang-up";

const listen = async (server: http.Server): Promise<string> => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

/**
 * The whole path, with a real Postgres and a real Redis: Meta's signed webhook,
 * the queues, the chat, the send to a pretend Meta, and the customer's webhook.
 */
describe.skipIf(noTestDatabase || !process.env["API_TEST_REDIS"])(
  "WhatsApp Official, from end to end",
  () => {
    const WABA = String(Date.now());
    const PHONE = `${WABA}1`;
    const customer = new FakeWebhookSender();
    /** What Meta is asked to send. */
    let sends: Record<string, unknown>[] = [];
    let answerSend: (body: Record<string, unknown>) => Answer;
    let api: string;
    let accountId: string;
    let deviceId: string;
    const servers: http.Server[] = [];

    const meta = (
      path: string,
      query: URLSearchParams,
      body: Record<string, unknown>,
    ): Answer => {
      // The login token is exchanged first; the long one keeps its prefix.
      if (path === "/oauth/access_token") {
        return { body: { access_token: query.get("fb_exchange_token") } };
      }
      if (path === "/debug_token") {
        const token = query.get("input_token");
        return {
          body: {
            data: {
              app_id: token?.startsWith("other") ? "888" : 777,
              is_valid: true,
              expires_at: 0,
              scopes: [
                "whatsapp_business_management",
                "whatsapp_business_messaging",
              ],
              granular_scopes: [
                { scope: "whatsapp_business_messaging", target_ids: [WABA] },
              ],
            },
          },
        };
      }
      if (path === `/${WABA}/phone_numbers`) {
        return {
          body: { data: [{ id: PHONE, display_phone_number: "+55 11 3333" }] },
        };
      }
      if (path === `/${WABA}/subscribed_apps`) {
        return { body: { success: true } };
      }
      if (path === `/${WABA}/message_templates`) {
        const page = Number(query.get("after") ?? 0);
        return {
          body: {
            data: Array.from({ length: 100 }, (_, i) => ({
              id: `${page}${String(i).padStart(3, "0")}`,
              name: `template_${page}_${i}`,
              language: "pt_BR",
              category: "UTILITY",
              status: "APPROVED",
              components: [
                {
                  type: "BODY",
                  text: "Oi {{1}}",
                  example: { body_text: [["Ana"]] },
                },
              ],
            })),
            paging: {
              cursors: { after: String(page + 1) },
              ...(page < 2 ? { next: "https://next" } : {}),
            },
          },
        };
      }
      if (path === `/${PHONE}/messages`) {
        sends.push(body);
        return answerSend(body);
      }
      return { status: 404, body: { error: { code: 100 } } };
    };

    const accept = (): Answer => ({
      body: { messages: [{ id: `wamid.${randomUUID()}` }] },
    });

    const post = (
      value: unknown,
      { signature }: { signature?: string } = {},
    ): Promise<Response> => {
      const body = JSON.stringify({
        object: "whatsapp_business_account",
        entry: [
          {
            id: WABA,
            changes: [
              {
                field: "messages",
                value: {
                  metadata: { phone_number_id: PHONE },
                  ...(value as object),
                },
              },
            ],
          },
        ],
      });
      const hash = createHmac("sha256", SECRET).update(body).digest("hex");
      return fetch(`${api}/api/webhooks/whatsapp-official`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Hub-Signature-256": signature ?? `sha256=${hash}`,
        },
        body,
      });
    };
    const now = (): string => String(Math.floor(Date.now() / 1000));
    const text = (bsuid: string, body: string) => ({
      contacts: [{ user_id: bsuid, profile: { name: "Ana" } }],
      messages: [
        {
          id: `wamid.${randomUUID()}`,
          from_user_id: bsuid,
          timestamp: now(),
          type: "text",
          text: { body },
        },
      ],
    });
    const chatOf = (bsuid: string) =>
      vi.waitFor(
        async () => {
          const chat = await prisma.chat.findFirst({
            where: { device_id: deviceId, bsuid },
            include: { messages: { orderBy: { occurred_at: "asc" } } },
          });
          expect(chat).not.toBeNull();
          return chat!;
        },
        { timeout: 5000 },
      );
    const send = (
      chatId: string,
      overrides: Partial<SendOfficialMessageInput> = {},
    ) =>
      container.resolve(SendOfficialMessageUseCase).execute({
        accountId,
        deviceId,
        to: { chatId },
        message: { type: "text", text: "resposta" },
        idempotencyKey: randomUUID(),
        source: "dashboard",
        ...overrides,
      });
    /** A send that Meta did not take: the request fails, and names the message
     *  it left in the chat. */
    const refused = async (
      chatId: string,
      expected: { statusCode: number; code: string },
    ): Promise<string> => {
      const error: unknown = await send(chatId).then(
        () => null,
        (cause: unknown) => cause,
      );
      expect(error).toMatchObject({
        ...expected,
        details: { chatId, messageId: expect.any(String) },
      });
      return (error as { details: { messageId: string } }).details.messageId;
    };
    const hasStatus = (id: string, expected: string) =>
      vi.waitFor(
        async () => {
          const message = await prisma.message.findUniqueOrThrow({
            where: { id },
          });
          expect(message.status).toBe(expected);
          return message;
        },
        { timeout: 8000 },
      );

    beforeAll(async () => {
      const graph = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          const url = new URL(req.url!, "http://meta");
          const raw = Buffer.concat(chunks).toString();
          const answer = meta(
            url.pathname.replace(/^\/v\d+\.\d+/, ""),
            url.searchParams,
            raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
          );
          if (answer === "hang-up") return void req.socket.destroy();
          res.writeHead(answer.status ?? 200, {
            "Content-Type": "application/json",
          });
          res.end(JSON.stringify(answer.body));
        });
      });
      const server = http.createServer(app);
      servers.push(graph, server);
      env.META_GRAPH_BASE_URL = await listen(graph);
      api = await listen(server);

      container.register(DI_TOKENS.WebhookSender, { useValue: customer });
      startQueues("all");
      ({ id: accountId } = await prisma.account.create({
        data: { name: "e2e" },
      }));
      ({ id: deviceId } = await container
        .resolve(RegisterOfficialDeviceUseCase)
        .execute(accountId, "user", {
          name: "Loja",
          token: "token-of-our-own-app",
          businessId: WABA,
          phoneId: PHONE,
        }));
      await prisma.device_webhook.createMany({
        data: ["onReceive", "onMessageStatus", "onSend"].map((hook) => ({
          device_id: deviceId,
          hook,
          url: `https://customer.example/${hook}`,
          enabled_at: new Date(),
        })),
      });
    }, 20_000);

    beforeEach(() => {
      sends = [];
      customer.sent.length = 0;
      answerSend = accept;
    });

    afterAll(async () => {
      await container
        .resolve<IDeviceEventsListener>(DI_TOKENS.DeviceEventsListener)
        .shutdown();
      await container
        .resolve<IQueueProvider>(DI_TOKENS.QueueProvider)
        .shutdown();
      for (const server of servers) server.close();
      await prisma.account.delete({ where: { id: accountId } });
    });

    it("Meta can verify the URL, and nobody else can", async () => {
      const verify = (token: string) =>
        fetch(
          `${api}/api/webhooks/whatsapp-official?hub.mode=subscribe&hub.challenge=42&hub.verify_token=${token}`,
        );
      const answer = await verify(VERIFY);
      expect([answer.status, await answer.text()]).toEqual([200, "42"]);
      expect((await verify("wrong")).status).toBe(403);
    });

    it("what is not signed by the app is refused, and leaves nothing", async () => {
      const count = () =>
        prisma.message.count({ where: { device_id: deviceId } });
      const before = await count();
      const signature = `sha256=${"0".repeat(64)}`;
      for (const bad of [signature, "sha256=", "x"]) {
        const answer = await post(text("BR.x", "oi"), { signature: bad });
        expect(answer.status).toBe(401);
      }
      expect(await count()).toBe(before);
    });

    it("a token of another app is refused", async () => {
      await expect(
        container
          .resolve(UpdateOfficialCredentialsUseCase)
          .execute(accountId, "user", deviceId, {
            accessToken: "other-app-token-123456",
          }),
      ).rejects.toMatchObject({ code: "OFFICIAL_TOKEN_INVALID" });
    });

    it("from a message of a person to the answer, and the customer hears all of it", async () => {
      const incoming = text("BR.1", "quanto custa?");
      expect((await post(incoming)).status).toBe(200);
      expect((await post(incoming)).status).toBe(200); // Meta repeats
      const chat = await chatOf("BR.1");
      expect(chat.messages).toHaveLength(1);
      expect(chat.close_window_at!.getTime()).toBeGreaterThan(
        Date.now() + 23 * 60 * 60 * 1000,
      );

      const { messageId } = await send(chat.id, {
        replyToMessageId: chat.messages[0]!.id,
      });
      const sent = await hasStatus(messageId, "SERVER_ACK");
      expect(sends).toMatchObject([
        {
          messaging_product: "whatsapp",
          recipient: "BR.1",
          type: "text",
          text: { body: "resposta" },
          context: { message_id: incoming.messages[0]!.id },
          biz_opaque_callback_data: messageId,
        },
      ]);

      // The phone shows up for the first time, and the read one comes first.
      const status = (value: string) =>
        post({
          contacts: [{ user_id: "BR.1", wa_id: "5511988887777" }],
          statuses: [
            {
              id: sent.wa_message_id,
              status: value,
              timestamp: now(),
              recipient_user_id: "BR.1",
            },
          ],
        });
      await status("read");
      await hasStatus(messageId, "READ");
      await status("delivered");
      await vi.waitFor(async () =>
        expect((await chatOf("BR.1")).phone).toBe("5511988887777"),
      );

      await vi.waitFor(
        () =>
          expect(
            customer.sent
              .map(({ event }) => event.type)
              .filter((type) => type.startsWith("message"))
              .sort(),
          ).toEqual(["message.received", "message.sent", "message.status"]),
        { timeout: 8000 },
      );
      const received = customer.sent.find(
        ({ event }) => event.type === "message.received",
      );
      expect(received?.event.data).toMatchObject({
        chatId: chat.id,
        chatJid: null,
        senderName: "Ana",
        preview: "quanto custa?",
      });
    }, 20_000);

    it("keeps the order of a chat, and answers the same key once", async () => {
      await post(text("BR.2", "oi"));
      const chat = await chatOf("BR.2");
      const key = randomUUID();
      const [first, again] = [
        await send(chat.id, { idempotencyKey: key }),
        await send(chat.id, { idempotencyKey: key }),
      ];
      expect(again.messageId).toBe(first.messageId);
      const others = [];
      for (const body of ["2", "3", "4"]) {
        others.push(
          await send(chat.id, { message: { type: "text", text: body } }),
        );
      }
      await hasStatus(others.at(-1)!.messageId, "SERVER_ACK");
      expect(
        sends.map((body) => (body["text"] as { body: string }).body),
      ).toEqual(["resposta", "2", "3", "4"]);
    }, 15_000);

    it("shows Meta's error in the message, and Meta's word closes the window", async () => {
      await post(text("BR.3", "oi"));
      const chat = await chatOf("BR.3");
      answerSend = () => ({
        status: 400,
        body: {
          error: {
            code: 131047,
            message: "(#131047) Re-engagement message",
            error_data: { details: "More than 24 hours have passed" },
          },
        },
      });
      // The send is made by the request: Meta's refusal is its answer.
      const messageId = await refused(chat.id, {
        statusCode: 422,
        code: "META_REQUEST_FAILED",
      });
      expect(await hasStatus(messageId, "FAILED")).toMatchObject({
        error_code: 131047,
        error_reason: "window_closed",
        error_details: "More than 24 hours have passed",
      });
      expect(sends).toHaveLength(1);
      await expect(send(chat.id)).rejects.toMatchObject({
        code: "WINDOW_CLOSED",
      });
    }, 15_000);

    it("without an answer it never sends twice, and a status settles it", async () => {
      await post(text("BR.4", "oi"));
      const chat = await chatOf("BR.4");
      answerSend = () => "hang-up";
      // Nobody knows whether it left: it fails, and nothing sends it again.
      const messageId = await refused(chat.id, {
        statusCode: 503,
        code: "META_UNAVAILABLE",
      });
      expect(await hasStatus(messageId, "FAILED")).toMatchObject({
        error_code: null,
        error_reason: "meta_unavailable",
        wa_message_id: null,
      });
      await runQueueMaintenance();
      expect(sends).toHaveLength(1);

      await post({
        statuses: [
          {
            id: "wamid.late",
            status: "delivered",
            timestamp: now(),
            biz_opaque_callback_data: messageId,
          },
        ],
      });
      // It had arrived: Meta's status proves the failure wrong.
      expect(await hasStatus(messageId, "DELIVERY_ACK")).toMatchObject({
        wa_message_id: "wamid.late",
        error_reason: null,
        failed_at: null,
      });
    }, 15_000);

    it("never tries again what Meta did not accept: a person sends it again", async () => {
      await post(text("BR.5", "oi"));
      const chat = await chatOf("BR.5");
      answerSend = () =>
        sends.length === 1
          ? { status: 429, body: { error: { code: 130429 } } }
          : accept();
      const messageId = await refused(chat.id, {
        statusCode: 422,
        code: "META_REQUEST_FAILED",
      });
      expect(await hasStatus(messageId, "FAILED")).toMatchObject({
        error_code: 130429,
      });
      await runQueueMaintenance();
      expect(sends).toHaveLength(1);

      // As a new message, with what the first one said.
      const again = await container.resolve(SendOfficialMessageUseCase).resend({
        accountId,
        deviceId,
        messageId,
        idempotencyKey: randomUUID(),
        source: "dashboard",
      });
      expect(again.messageId).not.toBe(messageId);
      await hasStatus(again.messageId, "SERVER_ACK");
      expect(sends).toHaveLength(2);
      expect(sends[1]).toMatchObject({
        text: { body: "resposta" },
        biz_opaque_callback_data: again.messageId,
      });
      // The first one stays as it failed.
      await hasStatus(messageId, "FAILED");
    }, 20_000);

    it("a token that stops working is told, and a new one brings the device back", async () => {
      await post(text("BR.6", "oi"));
      const chat = await chatOf("BR.6");
      answerSend = () => ({ status: 401, body: { error: { code: 190 } } });
      await hasStatus(
        await refused(chat.id, {
          statusCode: 422,
          code: "META_REQUEST_FAILED",
        }),
        "FAILED",
      );
      // In the event log, read with `get_updates`: there is no webhook for it.
      await vi.waitFor(
        async () =>
          expect(
            await prisma.device_event.findMany({
              where: { device_id: deviceId, type: "official.status" },
              select: { payload: true },
            }),
          ).toContainEqual({
            payload: { status: "CREDENTIALS_INVALID", reason: "auth_invalid" },
          }),
        { timeout: 8000 },
      );
      const device = await container
        .resolve(UpdateOfficialCredentialsUseCase)
        .execute(accountId, "user", deviceId, {
          accessToken: "another-token-of-our-app",
        });
      expect(device.status).toBe("ACTIVE");
      expect(JSON.stringify(device)).not.toContain("token-of");
    }, 15_000);

    it("imports the templates page by page, and sends one outside of the window", async () => {
      await container
        .resolve(SyncAccountTemplatesUseCase)
        .execute(accountId, deviceId);
      const { templates } = await vi.waitFor(
        async () => {
          const result = await container
            .resolve(ListTemplatesUseCase)
            .execute(accountId, deviceId);
          expect(result.sync).toMatchObject({
            status: "DONE",
            savedTemplates: 300,
          });
          return result;
        },
        { timeout: 15_000 },
      );
      expect(templates).toHaveLength(300);

      // Somebody who never wrote.
      const { messageId } = await send("", {
        to: { phone: "5511977776666" },
        message: {
          type: "template",
          templateId: templates[0]!.id,
          variables: { "body.1": "Bia" },
        },
      });
      await hasStatus(messageId, "SERVER_ACK");
      expect(sends).toMatchObject([
        {
          to: "5511977776666",
          type: "template",
          template: {
            name: "template_0_0",
            language: { code: "pt_BR" },
            components: [
              { type: "body", parameters: [{ type: "text", text: "Bia" }] },
            ],
          },
        },
      ]);
    }, 30_000);

    it("a broken item gets its 200 too, and the good ones go through", async () => {
      const good = text("BR.7", "oi");
      const answer = await post({
        ...good,
        messages: [{ broken: true }, ...good.messages],
      });
      expect(answer.status).toBe(200);
      // Applied before the answer: nothing to wait for.
      const chat = await prisma.chat.findFirstOrThrow({
        where: { device_id: deviceId, bsuid: "BR.7" },
        include: { messages: true },
      });
      expect(chat.messages).toHaveLength(1);
    });
  },
);
