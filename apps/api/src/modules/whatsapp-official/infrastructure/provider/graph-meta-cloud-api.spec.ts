import { createHmac } from "node:crypto";
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { setTimeout } from "node:timers/promises";
import {
  MetaApiError,
  MetaUnreachableError,
} from "@modules/whatsapp-official/domain/value-object/meta-error";
import type { OfficialOutgoing } from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";
import { GraphMetaCloudApi } from "./graph-meta-cloud-api";

const { env } = vi.hoisted(() => ({
  env: {
    META_APP_ID: "1234567890",
    META_APP_SECRET: "the-app-secret",
    META_GRAPH_API_VERSION: "v27.0",
    META_GRAPH_BASE_URL: "",
  },
}));
vi.mock("@core/config", () => ({ env }));

const TOKEN = "EAAG-secret-token";

interface Received {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

type Handler = (
  req: IncomingMessage,
  res: ServerResponse,
) => void | Promise<void>;

/** A server of this machine, instead of Meta. */
class LocalServer {
  readonly received: Received[] = [];
  private readonly handlers: Handler[] = [];
  private readonly server: Server = createServer((req, res) => {
    const handler = this.handlers.shift();
    if (handler) void handler(req, res);
    else void this.json(200, { success: true })(req, res);
  });

  get origin(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  start(): Promise<void> {
    return new Promise((resolve) =>
      this.server.listen(0, "127.0.0.1", resolve),
    );
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  /** How it handles the next request. */
  next(handler: Handler, beforeReading?: () => Promise<void>): void {
    this.handlers.push(async (req, res) => {
      const { pathname, searchParams } = new URL(req.url!, this.origin);
      const received: Received = {
        method: req.method!,
        path: pathname,
        query: searchParams,
        headers: req.headers,
        body: Buffer.alloc(0),
      };
      this.received.push(received);
      await beforeReading?.();
      try {
        received.body = await buffer(req);
      } catch {
        return; // the client left halfway
      }
      await handler(req, res);
    });
  }

  answer(status: number, body: unknown, headers = {}): void {
    this.next(this.json(status, body, headers));
  }

  private json =
    (status: number, body: unknown, headers = {}): Handler =>
    (_req, res) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        ...headers,
      });
      res.end(JSON.stringify(body));
    };
}

describe("GraphMetaCloudApi", () => {
  let meta: LocalServer;
  let elsewhere: LocalServer;
  let logger: ReturnType<typeof mockLoggerProvider>;
  let sut: GraphMetaCloudApi;

  // New ones each time: a request that a spec left halfway can still arrive.
  beforeEach(async () => {
    meta = new LocalServer();
    elsewhere = new LocalServer();
    await Promise.all([meta.start(), elsewhere.start()]);
    env.META_GRAPH_BASE_URL = meta.origin;
    logger = mockLoggerProvider();
    sut = new GraphMetaCloudApi(logger);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all([meta.stop(), elsewhere.stop()]);
  });

  const failure = (call: Promise<unknown>): Promise<unknown> =>
    call.then(
      () => {
        throw new Error("It should have failed");
      },
      (error: unknown) => error,
    );
  const text: OfficialOutgoing = {
    type: "text",
    text: { body: "Olá ☕", preview_url: true },
    context: { message_id: "wamid.old" },
  };
  const send = () =>
    sut.send(TOKEN, "200", { phone: "5511988887777" }, text, "message-1");

  describe("every request", () => {
    it("has the version, the token and the proof", async () => {
      meta.answer(200, { success: true });
      await sut.subscribe(TOKEN, "100");

      expect(meta.received).toHaveLength(1);
      const { method, path, query, headers, body } = meta.received[0]!;
      expect([method, path]).toEqual(["POST", "/v27.0/100/subscribed_apps"]);
      expect(headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect([...query]).toEqual([
        [
          "appsecret_proof",
          createHmac("sha256", "the-app-secret").update(TOKEN).digest("hex"),
        ],
      ]);
      expect(body).toHaveLength(0);
    });

    it("unsubscribe", async () => {
      meta.answer(200, { success: true });
      await sut.unsubscribe(TOKEN, "100");
      expect(meta.received[0]).toMatchObject({
        method: "DELETE",
        path: "/v27.0/100/subscribed_apps",
      });
    });
  });

  describe("send", () => {
    it("to a phone, with our id and the whole message", async () => {
      meta.answer(200, {
        messaging_product: "whatsapp",
        contacts: [
          { input: "5511988887777", wa_id: "551188887777", user_id: "BR.1" },
        ],
        messages: [{ id: "wamid.new", message_status: "accepted" }],
      });
      await expect(send()).resolves.toEqual({
        waMessageId: "wamid.new",
        phone: "551188887777",
        bsuid: "BR.1",
      });

      const { method, path, headers, body } = meta.received[0]!;
      expect([method, path]).toEqual(["POST", "/v27.0/200/messages"]);
      expect(headers["content-type"]).toBe("application/json");
      expect(JSON.parse(body.toString())).toEqual({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: "5511988887777",
        biz_opaque_callback_data: "message-1",
        ...text,
      });
    });

    it("a list and a reaction, with the bodies Meta documents", async () => {
      const list: OfficialOutgoing = {
        type: "interactive",
        interactive: {
          type: "list",
          header: { type: "text", text: "Agenda" },
          body: { text: "Qual serviço?" },
          footer: { text: "Pingo" },
          action: {
            button: "Ver serviços",
            sections: [
              {
                title: "Cabelo",
                rows: [{ id: "cut", title: "Corte", description: "40 min" }],
              },
            ],
          },
        },
      };
      const reaction: OfficialOutgoing = {
        type: "reaction",
        reaction: { message_id: "wamid.in", emoji: "👍" },
      };
      for (const message of [list, reaction]) {
        meta.answer(200, { messages: [{ id: "wamid.new" }] });
        await sut.send(TOKEN, "200", { phone: "5511988887777" }, message, "m");
      }
      expect(
        meta.received.map(({ body }) => JSON.parse(body.toString()) as object),
      ).toEqual([
        {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: "5511988887777",
          biz_opaque_callback_data: "m",
          type: "interactive",
          interactive: {
            type: "list",
            header: { type: "text", text: "Agenda" },
            body: { text: "Qual serviço?" },
            footer: { text: "Pingo" },
            action: {
              button: "Ver serviços",
              sections: [
                {
                  title: "Cabelo",
                  rows: [{ id: "cut", title: "Corte", description: "40 min" }],
                },
              ],
            },
          },
        },
        {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: "5511988887777",
          biz_opaque_callback_data: "m",
          type: "reaction",
          reaction: { message_id: "wamid.in", emoji: "👍" },
        },
      ]);
    });

    it("to a BSUID, in another field", async () => {
      meta.answer(200, { messages: [{ id: "wamid.new" }] });
      await expect(
        sut.send(TOKEN, "200", { bsuid: "BR.1" }, text, "message-1"),
      ).resolves.toEqual({
        waMessageId: "wamid.new",
        phone: null,
        bsuid: null,
      });

      const body = JSON.parse(meta.received[0]!.body.toString()) as object;
      expect(body).toMatchObject({ recipient: "BR.1" });
      expect(body).not.toHaveProperty("to");
    });

    it.each([{}, { messages: [] }, { messages: [{}] }, null, []])(
      "an answer without the id may be of a message that was sent: %j",
      async (answer) => {
        meta.answer(200, answer);
        const error = await failure(send());
        expect(error).toBeInstanceOf(MetaUnreachableError);
        expect(error).toMatchObject({ mayHaveArrived: true });
      },
    );
  });

  it("markRead", async () => {
    meta.answer(200, { success: true });
    await sut.markRead(TOKEN, "200", "wamid.in");
    const { method, path, body } = meta.received[0]!;
    expect([method, path]).toEqual(["POST", "/v27.0/200/messages"]);
    expect(JSON.parse(body.toString())).toEqual({
      messaging_product: "whatsapp",
      status: "read",
      message_id: "wamid.in",
    });
  });

  describe("errors", () => {
    const details = "Message to 5511988887777 failed";

    it.each([
      ["the details", { message: "m", error_data: { details } }, details],
      ["or else the message", { message: "m" }, "m"],
      ["or nothing", {}, null],
    ])("Meta's, with its code and %s", async (_name, rest, expected) => {
      meta.answer(400, { error: { code: 131026, ...rest } });
      const error = await failure(send());

      expect(error).toBeInstanceOf(MetaApiError);
      expect(error).toMatchObject({
        metaCode: 131026,
        metaDetails: expected,
        reason: "recipient_unavailable",
      });
      expect((error as Error).message).not.toContain("5511988887777");
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it("a failure of theirs is not a refusal, even with a code", async () => {
      meta.answer(503, { error: { code: 131016, message: "Service down" } });
      expect(await failure(send())).toMatchObject({
        reason: "meta_unavailable",
        canRetry: true,
        mayHaveArrived: true,
      });
    });

    it.each([{ code: 999999 }, {}])(
      "nor is one that the catalog does not know: %j",
      async (error) => {
        meta.answer(500, { error });
        expect(await failure(send())).toMatchObject({ mayHaveArrived: true });
      },
    );

    it("may not have a code", async () => {
      meta.answer(400, { error: { message: "Something" } });
      const error = await failure(send());
      expect(error).toBeInstanceOf(MetaApiError);
      expect(error).toMatchObject({ metaCode: null });
    });

    it("logs how much of the limit was used, and nothing else", async () => {
      const usage = '{"100":[{"type":"messaging","call_count":100}]}';
      meta.answer(
        429,
        { error: { code: 80007, message: details } },
        { "X-Business-Use-Case-Usage": usage },
      );
      await failure(send());
      expect(logger.warn.mock.calls).toEqual([
        [{ status: 429, usage }, expect.any(String)],
      ]);
    });

    it.each([
      [200, "<html>proxy</html>"],
      [400, "Bad Request"],
      [502, "<html>Bad gateway</html>"],
      [503, ""],
      [500, '{"message":"not the error of Meta"}'],
      [500, '{"error":"a text"}'],
    ])(
      "%i with %j came from something else, and nobody knows",
      async (status, body) => {
        meta.next((_req, res) => void res.writeHead(status).end(body));
        const error = await failure(send());
        expect(error).toBeInstanceOf(MetaUnreachableError);
        expect(error).toMatchObject({ mayHaveArrived: true });
      },
    );

    it("a refused connection certainly did not arrive", async () => {
      const closed = new LocalServer();
      await closed.start();
      env.META_GRAPH_BASE_URL = closed.origin;
      await closed.stop();

      const error = await failure(send());
      expect(error).toBeInstanceOf(MetaUnreachableError);
      expect(error).toMatchObject({ mayHaveArrived: false });
      expect(JSON.stringify(error)).not.toContain(TOKEN);
    });

    it.each<[string, Handler]>([
      ["before the answer", (req) => void req.socket.destroy()],
      [
        "in the middle of it",
        (req, res) => {
          res.writeHead(200, { "Content-Length": "1000" });
          res.write('{"messages":', () => req.socket.destroy());
        },
      ],
    ])("a connection cut %s may have arrived", async (_name, handler) => {
      meta.next(handler);
      const error = await failure(send());
      expect(error).toBeInstanceOf(MetaUnreachableError);
      expect(error).toMatchObject({ mayHaveArrived: true });
    });

    it.each<[string, Handler]>([
      ["to answer", () => {}],
      ["to end the answer", (_req, res) => void res.writeHead(200).write("{")],
    ])("does not wait forever for it %s", async (_name, handler) => {
      const original = AbortSignal.timeout.bind(AbortSignal);
      const timeout = vi
        .spyOn(AbortSignal, "timeout")
        .mockImplementation(() => original(100));
      meta.next(handler);

      const error = await failure(send());
      expect(error).toBeInstanceOf(MetaUnreachableError);
      expect(error).toMatchObject({ mayHaveArrived: true });
      expect(timeout).toHaveBeenCalledExactlyOnceWith(20_000);
    });

    it("never takes the token somewhere else", async () => {
      meta.next(
        (_req, res) =>
          void res.writeHead(307, { Location: `${elsewhere.origin}/` }).end(),
      );
      expect(await failure(send())).toMatchObject({ mayHaveArrived: true });
      expect(elsewhere.received).toEqual([]);
    });
  });

  describe("inspectToken", () => {
    it("asks as the app, and reads who the token is for", async () => {
      meta.answer(200, {
        data: {
          app_id: 1234567890,
          type: "SYSTEM_USER",
          is_valid: true,
          expires_at: 1_764_417_600,
          scopes: ["whatsapp_business_messaging", "public_profile"],
          granular_scopes: [
            {
              scope: "whatsapp_business_messaging",
              target_ids: ["100", 101],
            },
            { scope: "whatsapp_business_management" },
          ],
        },
      });
      await expect(sut.inspectToken(TOKEN)).resolves.toEqual({
        isValid: true,
        appId: "1234567890",
        expiresAt: new Date(1_764_417_600_000),
        scopes: ["whatsapp_business_messaging", "public_profile"],
        targets: { whatsapp_business_messaging: ["100", "101"] },
      });

      const { method, path, query, headers } = meta.received[0]!;
      const appToken = "1234567890|the-app-secret";
      expect([method, path]).toEqual(["GET", "/v27.0/debug_token"]);
      expect(headers.authorization).toBe(`Bearer ${appToken}`);
      expect(Object.fromEntries(query)).toEqual({
        input_token: TOKEN,
        appsecret_proof: createHmac("sha256", "the-app-secret")
          .update(appToken)
          .digest("hex"),
      });
    });

    it.each([
      [
        "the end of its access to data, when the token itself never ends",
        { expires_at: 0, data_access_expires_at: 1_800_000_000 },
        1_800_000_000,
      ],
      [
        "the end of its access to data, when that comes first",
        { expires_at: 1_900_000_000, data_access_expires_at: 1_800_000_000 },
        1_800_000_000,
      ],
      [
        "its own end, when it comes before the one of the data",
        { expires_at: 1_700_000_000, data_access_expires_at: 1_800_000_000 },
        1_700_000_000,
      ],
    ])("the token expires at %s", async (_name, ends, seconds) => {
      meta.answer(200, { data: { is_valid: true, ...ends } });
      expect((await sut.inspectToken(TOKEN)).expiresAt).toEqual(
        new Date(seconds * 1000),
      );
    });

    it("a token with neither end never expires", async () => {
      meta.answer(200, {
        data: { is_valid: true, expires_at: 0, data_access_expires_at: 0 },
      });
      expect((await sut.inspectToken(TOKEN)).expiresAt).toBeNull();
    });

    it.each([
      ["of a token that does not work", { error: { code: 190 } }],
      ["that says little", { expires_at: 0 }],
    ])("reads an answer %s", async (_name, data) => {
      meta.answer(200, { data });
      await expect(sut.inspectToken(TOKEN)).resolves.toEqual({
        isValid: false,
        appId: null,
        expiresAt: null,
        scopes: [],
        targets: {},
      });
    });
  });

  describe("the login's token", () => {
    it("exchanges the login's code for the system user's token, as the app", async () => {
      meta.answer(200, { access_token: "system-token", token_type: "bearer" });
      await expect(sut.exchangeLogin("the-code")).resolves.toBe("system-token");

      const { path, query } = meta.received[0]!;
      expect(path).toBe("/v27.0/oauth/access_token");
      expect(query.get("code")).toBe("the-code");
      expect(query.get("client_id")).toBe("1234567890");
      expect(query.get("grant_type")).toBeNull();
      expect(query.get("fb_exchange_token")).toBeNull();
    });

    it("extends a token that expires with Meta's exchange", async () => {
      meta.answer(200, { access_token: "later-token" });
      await expect(sut.extendToken(TOKEN)).resolves.toBe("later-token");

      const { query } = meta.received[0]!;
      expect(query.get("grant_type")).toBe("fb_exchange_token");
      expect(query.get("fb_exchange_token")).toBe(TOKEN);
      expect(query.get("code")).toBeNull();
    });

    it("says when Meta refuses the code", async () => {
      meta.answer(400, { error: { code: 100 } });
      await expect(sut.exchangeLogin("used-code")).rejects.toBeInstanceOf(
        MetaApiError,
      );
    });
  });

  describe("listGrantedAccounts", () => {
    it("reads the accounts given to the system user, once each", async () => {
      meta.answer(200, { data: [{ id: "100" }, { id: 100 }, { id: "101" }] });

      await expect(sut.listGrantedAccounts(TOKEN)).resolves.toEqual([
        "100",
        "101",
      ]);
      expect(meta.received.map(({ path }) => path)).toEqual([
        "/v27.0/me/assigned_whatsapp_business_accounts",
      ]);
    });

    it("fails when Meta refuses", async () => {
      meta.answer(400, { error: { code: 190 } });
      await expect(sut.listGrantedAccounts(TOKEN)).rejects.toBeInstanceOf(
        MetaApiError,
      );
    });
  });

  describe("listPhoneNumbers", () => {
    const phone = (id: unknown) => ({
      id,
      display_phone_number: "+55 11 99999-0000",
    });

    it("reads every page", async () => {
      meta.answer(200, {
        data: [
          { ...phone(200), verified_name: "Loja", quality_rating: "GREEN" },
        ],
        paging: { cursors: { before: "a", after: "b" }, next: "https://next" },
      });
      // The last page still has a cursor.
      meta.answer(200, {
        data: [phone("201")],
        paging: { cursors: { before: "b", after: "c" } },
      });

      await expect(sut.listPhoneNumbers(TOKEN, "100")).resolves.toEqual([
        {
          id: "200",
          displayPhoneNumber: "+55 11 99999-0000",
          verifiedName: "Loja",
          qualityRating: "GREEN",
        },
        {
          id: "201",
          displayPhoneNumber: "+55 11 99999-0000",
          verifiedName: null,
          qualityRating: null,
        },
      ]);
      expect(meta.received.map(({ path }) => path)).toEqual([
        "/v27.0/100/phone_numbers",
        "/v27.0/100/phone_numbers",
      ]);
      expect(meta.received.map(({ query }) => query.get("after"))).toEqual([
        null,
        "b",
      ]);
      expect(meta.received[0]!.query.get("limit")).toBe("100");
    });

    it("stops, even if the pages never end", async () => {
      const page = {
        data: [phone("200")],
        paging: { cursors: { after: "a" }, next: "https://next" },
      };
      for (let count = 0; count < 12; count++) meta.answer(200, page);
      await expect(sut.listPhoneNumbers(TOKEN, "100")).resolves.toHaveLength(
        10,
      );
      expect(meta.received).toHaveLength(10);
    });
  });

  describe("getHealth", () => {
    const phone = {
      id: "200",
      display_phone_number: "+55 11 99999-0000",
      quality_rating: "YELLOW",
    };
    const health = (canSend: string, ...entities: object[]) => ({
      health_status: { can_send_message: canSend, entities },
    });

    it.each([
      [
        "blocked, with the first code",
        health(
          "BLOCKED",
          { entity_type: "PHONE_NUMBER", can_send_message: "AVAILABLE" },
          {
            entity_type: "WABA",
            errors: [
              { error_description: "x" },
              { error_code: 141006, error_description: "x" },
              { error_code: 141010 },
            ],
          },
        ),
        "BLOCKED",
        141006,
      ],
      ["limited", health("LIMITED", {}), "LIMITED", null],
      ["available", health("AVAILABLE"), "AVAILABLE", null],
      ["something new", health("NEW_VALUE"), "AVAILABLE", null],
      ["nothing", {}, "AVAILABLE", null],
    ])("says it is %s", async (_name, extra, canSend, errorCode) => {
      meta.answer(200, { ...phone, ...extra });
      await expect(sut.getHealth(TOKEN, "200")).resolves.toEqual({
        id: "200",
        displayPhoneNumber: "+55 11 99999-0000",
        verifiedName: null,
        qualityRating: "YELLOW",
        canSend,
        errorCode,
      });
      expect(meta.received[0]!.path).toBe("/v27.0/200");
      expect(meta.received[0]!.query.get("fields")).toContain("health_status");
    });
  });

  describe("uploadMedia", () => {
    const upload = (
      body: Readable,
      sizeBytes: number,
      fileName = "nota.pdf",
    ): Promise<string> =>
      sut.uploadMedia(TOKEN, "200", {
        body,
        mimeType: "application/pdf",
        fileName,
        sizeBytes,
      });

    it("sends the file as it comes, with the exact size", async () => {
      meta.answer(200, { id: 900 });
      const file = Buffer.from([0, 13, 10, 45, 45, 255]);
      await expect(
        upload(
          Readable.from([file.subarray(0, 2), file.subarray(2)]),
          file.length,
          'nota"\r\nX-Other: ç.pdf',
        ),
      ).resolves.toBe("900");

      const { method, path, headers, body } = meta.received[0]!;
      expect([method, path]).toEqual(["POST", "/v27.0/200/media"]);
      expect(headers["content-length"]).toBe(String(body.length));
      expect(headers["transfer-encoding"]).toBeUndefined();
      expect(headers.authorization).toBe(`Bearer ${TOKEN}`);

      // The name never ends its header.
      expect(body.toString("latin1")).toContain(
        'filename="nota%22%0D%0AX-Other%3A%20%C3%A7.pdf"\r\n',
      );
      // And the rest, as any server reads it.
      const form = await new Response(new Uint8Array(body), {
        headers: { "Content-Type": headers["content-type"]! },
      }).formData();
      expect(form.get("messaging_product")).toBe("whatsapp");
      expect(form.get("type")).toBe("application/pdf");
      const sent = form.get("file") as File;
      expect(sent.type).toBe("application/pdf");
      expect(Buffer.from(await sent.arrayBuffer())).toEqual(file);
    });

    it("reads the file only as fast as Meta does", async () => {
      const chunk = Buffer.alloc(1024 * 1024, 1);
      const chunks = 64;
      let produced = 0;
      const body = Readable.from(
        (function* () {
          for (; produced < chunks; produced++) yield chunk;
        })(),
      );
      let producedWhileItWaited = 0;
      meta.next(
        (_req, res) => void res.writeHead(200).end('{"id":"900"}'),
        async () => {
          await setTimeout(100); // it does not read the request yet
          producedWhileItWaited = produced;
        },
      );
      await upload(body, chunk.length * chunks);

      expect(producedWhileItWaited).toBeGreaterThan(0);
      expect(producedWhileItWaited).toBeLessThan(chunks / 2);
      expect(produced).toBe(chunks);
    });

    it.each([
      ["fewer bytes than announced", 5, ["1234"]],
      ["no bytes", 5, []],
      ["more bytes than announced", 5, ["123", "456", "789"]],
    ])("refuses a file with %s", async (_name, sizeBytes, parts) => {
      meta.answer(200, { id: "900" });
      const body = Readable.from(parts.map((part) => Buffer.from(part)));
      const error = await failure(upload(body, sizeBytes));
      expect(error).toBeInstanceOf(BadRequestError);
    });

    it("a person who leaves halfway is not our mistake", async () => {
      meta.answer(200, { id: "900" });
      const body = Readable.from(
        (async function* () {
          yield Buffer.from("half");
          throw Object.assign(new Error("aborted"), { code: "ECONNRESET" });
        })(),
      );
      expect(await failure(upload(body, 100))).toBeInstanceOf(
        MetaUnreachableError,
      );
    });

    it("says why Meta refused it, and has longer to answer", async () => {
      const timeout = vi.spyOn(AbortSignal, "timeout");
      meta.answer(400, { error: { code: 131053, message: "Bad file" } });
      expect(
        await failure(upload(Readable.from([Buffer.from("x")]), 1)),
      ).toMatchObject({ reason: "media_upload_failed" });
      expect(timeout).toHaveBeenCalledExactlyOnceWith(180_000);
    });
  });

  describe("the number's own profile", () => {
    it("reads the about and the picture of its WhatsApp profile", async () => {
      meta.answer(200, {
        data: [
          {
            about: "Doces",
            profile_picture_url: "https://pps.whatsapp.net/v/p.jpg",
            messaging_product: "whatsapp",
          },
        ],
      });
      await expect(sut.getBusinessProfile(TOKEN, "200")).resolves.toEqual({
        about: "Doces",
        pictureUrl: "https://pps.whatsapp.net/v/p.jpg",
      });
      expect(meta.received[0]!.path).toBe(
        "/v27.0/200/whatsapp_business_profile",
      );
      expect(meta.received[0]!.query.get("fields")).toBe(
        "about,profile_picture_url",
      );

      meta.answer(200, { data: [] });
      await expect(sut.getBusinessProfile(TOKEN, "200")).resolves.toEqual({
        about: null,
        pictureUrl: null,
      });
    });

    it("downloads the picture only from Meta, without the token", async () => {
      const url = "https://pps.whatsapp.net/v/p.jpg";
      const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(
          new Response("jpeg", { headers: { "content-type": "image/jpeg" } }),
        );
      const { body, mimeType } = await sut.downloadPicture(url);
      expect(mimeType).toBe("image/jpeg");
      expect((await buffer(body)).toString()).toBe("jpeg");
      expect(fetch.mock.calls[0]![1]).not.toHaveProperty("headers");
      fetch.mockRestore();

      expect(
        await failure(sut.downloadPicture("https://evil.test/p.jpg")),
      ).toBeInstanceOf(MetaUnreachableError);
    });
  });

  describe("downloadMedia", () => {
    const download = () => sut.downloadMedia(TOKEN, "200", "900");

    it("asks where the file is, and then gets it with the token", async () => {
      meta.answer(200, {
        id: "900",
        url: `${meta.origin}/files/900`,
        mime_type: "image/png",
        file_size: "4",
      });
      meta.next((_req, res) => void res.writeHead(200).end("file"));

      const { body, mimeType } = await download();
      expect(mimeType).toBe("image/png");
      expect((await buffer(body)).toString()).toBe("file");

      const [description, file] = meta.received;
      expect(description!.path).toBe("/v27.0/900");
      expect(description!.query.get("phone_number_id")).toBe("200");
      expect(file!.path).toBe("/files/900");
      expect(file!.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect([...file!.query]).toEqual([]);
    });

    it("may not know the type", async () => {
      meta.answer(200, { url: `${meta.origin}/files/900` });
      meta.next((_req, res) => void res.writeHead(200).end("file"));
      const { body, mimeType } = await download();
      expect(mimeType).toBe("application/octet-stream");
      await buffer(body);
    });

    it.each([
      "http://lookaside.fbsbx.com/x",
      "https://fbsbx.com.evil.test/x",
      "https://evilfbsbx.com/x",
      "https://evil.test/lookaside.fbsbx.com",
      "https://lookaside.fbsbx.com@evil.test/x",
      "https://169.254.169.254/latest",
      "file:///etc/passwd",
    ])("never sends the token to %s", async (url) => {
      meta.answer(200, { url });
      const fetch = vi.spyOn(globalThis, "fetch");
      expect(await failure(download())).toBeInstanceOf(MetaUnreachableError);
      expect(logger.error).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce(); // only to ask where it is
    });

    it("nor to another port of the same machine", async () => {
      meta.answer(200, { url: `${elsewhere.origin}/x` });
      expect(await failure(download())).toBeInstanceOf(MetaUnreachableError);
      expect(elsewhere.received).toEqual([]);
    });

    it.each([
      "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=900",
      "https://scontent.fbcdn.net/x",
      "https://graph.facebook.com/x",
      "https://mmg.whatsapp.net/x",
    ])("only to Meta: %s", async (url) => {
      meta.answer(200, { url });
      const original = globalThis.fetch;
      const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation((input, init) =>
          input === url
            ? Promise.resolve(new Response("file"))
            : original(input, init),
        );
      const { body } = await download();
      expect((await buffer(body)).toString()).toBe("file");
      expect(fetch).toHaveBeenLastCalledWith(
        url,
        expect.objectContaining({
          redirect: "error",
          headers: { Authorization: `Bearer ${TOKEN}` },
        }),
      );
    });

    it("nor does it follow the file to another place", async () => {
      meta.answer(200, { url: `${meta.origin}/files/900` });
      meta.next(
        (_req, res) =>
          void res.writeHead(302, { Location: `${elsewhere.origin}/` }).end(),
      );
      expect(await failure(download())).toBeInstanceOf(MetaUnreachableError);
      expect(elsewhere.received).toEqual([]);
    });

    it("does not start a file that is too large", async () => {
      meta.answer(200, {
        url: `${meta.origin}/files/900`,
        file_size: 100 * 1024 * 1024 + 1,
      });
      expect(await failure(download())).toMatchObject({
        code: ErrorCodes.MEDIA_TOO_LARGE,
      });
      expect(meta.received).toHaveLength(1);
    });

    it("says when the file is not there any more", async () => {
      meta.answer(200, { url: `${meta.origin}/files/900` });
      meta.next((_req, res) => void res.writeHead(404).end("Not found"));
      const error = await failure(download());
      expect(error).toBeInstanceOf(MetaApiError);
      expect(error).toMatchObject({ metaCode: null });
    });

    it.each([429, 500, 503])(
      "%i does not say that it is gone",
      async (status) => {
        meta.answer(200, { url: `${meta.origin}/files/900` });
        meta.next((_req, res) => void res.writeHead(status).end("later"));
        expect(await failure(download())).toBeInstanceOf(MetaUnreachableError);
      },
    );

    it("fails when the file stops halfway", async () => {
      meta.answer(200, { url: `${meta.origin}/files/900` });
      meta.next((req, res) => {
        res.writeHead(200, { "Content-Length": "1000" });
        res.write("half", () => req.socket.destroy());
      });
      const { body } = await download();
      await expect(buffer(body)).rejects.toThrow();
    });
  });

  describe("listTemplates", () => {
    const template = {
      id: 7,
      name: "order_update",
      language: "pt_BR",
      category: "UTILITY",
      status: "APPROVED",
    };

    it("reads the first page", async () => {
      const components = [{ type: "BODY", text: "Oi", anything: 1 }];
      meta.answer(200, {
        data: [
          {
            ...template,
            quality_score: { score: "GREEN", date: 1 },
            rejected_reason: "NONE",
            parameter_format: "NAMED",
            components,
          },
          { ...template, id: "8", rejected_reason: "INVALID_FORMAT" },
          { ...template, id: "9" },
        ],
        paging: { cursors: { after: "next-cursor" }, next: "https://next" },
      });

      await expect(sut.listTemplates(TOKEN, "100", null)).resolves.toEqual({
        templates: [
          {
            ...template,
            id: "7",
            quality: "GREEN",
            rejectedReason: null,
            parameterFormat: "NAMED",
            components,
          },
          ...[
            ["8", "INVALID_FORMAT"],
            ["9", null],
          ].map(([id, rejectedReason]) => ({
            ...template,
            id,
            quality: null,
            rejectedReason,
            parameterFormat: "POSITIONAL",
            components: [],
          })),
        ],
        nextCursor: "next-cursor",
      });
      const { path, query } = meta.received[0]!;
      expect(path).toBe("/v27.0/100/message_templates");
      expect(query.get("limit")).toBe("100");
      expect(query.has("after")).toBe(false);
      expect(query.get("fields")).toMatch(/parameter_format,components$/);
    });

    it.each([
      ["a cursor, which the last page also has", { cursors: { after: "x" } }],
      ["nothing", {}],
      ["no cursor at all", { next: "https://next" }],
      ["nothing about pages", undefined],
    ])("ends with %s", async (_name, paging) => {
      meta.answer(200, { data: [], paging });
      await expect(
        sut.listTemplates(TOKEN, "100", "the cursor&limit=1"),
      ).resolves.toEqual({ templates: [], nextCursor: null });
      const { query } = meta.received[0]!;
      expect(query.getAll("after")).toEqual(["the cursor&limit=1"]);
      expect(query.getAll("limit")).toEqual(["100"]);
    });
  });
});
