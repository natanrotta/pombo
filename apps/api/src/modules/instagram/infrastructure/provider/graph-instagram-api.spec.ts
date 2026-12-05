import { createHmac } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { buffer } from "node:stream/consumers";
import type { InstagramSendable } from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import {
  InstagramApiError,
  InstagramPageAccessError,
  InstagramPageNotFoundError,
  InstagramUnreachableError,
} from "@modules/instagram/domain/value-object/instagram-error";
import { mockLoggerProvider } from "@test/mocks";
import { GraphInstagramApi } from "./graph-instagram-api";

const { env } = vi.hoisted(() => ({
  env: {
    META_APP_ID: "1234567890",
    META_APP_SECRET: "the-app-secret",
    META_GRAPH_API_VERSION: "v27.0",
    META_GRAPH_BASE_URL: "",
  },
}));
vi.mock("@core/config", () => ({ env }));

const IG = "17841473733036743";
const ACCESS = { instagramId: IG, token: "fb-token" };

interface Received {
  method: string;
  path: string;
  query: URLSearchParams;
  authorization: string | undefined;
  body: unknown;
}

/** A server of this machine, in place of Meta's API. */
class FakeGraph {
  readonly received: Received[] = [];
  private readonly answers: [number, unknown][] = [];
  private readonly server: Server = createServer(
    (req, res) => void this.handle(req, res),
  );

  get origin(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  answer(status: number, body: unknown): void {
    this.answers.push([status, body]);
  }

  start = (): Promise<void> =>
    new Promise((resolve) => this.server.listen(0, "127.0.0.1", resolve));

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  private async handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const { pathname, searchParams } = new URL(req.url!, this.origin);
    const raw = (await buffer(req)).toString();
    this.received.push({
      method: req.method!,
      path: pathname,
      query: searchParams,
      authorization: req.headers.authorization,
      body: !raw
        ? null
        : req.headers["content-type"]?.includes("json")
          ? JSON.parse(raw)
          : Object.fromEntries(new URLSearchParams(raw)),
    });
    const [status, body] = this.answers.shift() ?? [200, { success: true }];
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  }
}

describe("GraphInstagramApi", () => {
  let facebook: FakeGraph;
  let logger: ReturnType<typeof mockLoggerProvider>;
  let sut: GraphInstagramApi;

  beforeEach(async () => {
    facebook = new FakeGraph();
    await facebook.start();
    env.META_GRAPH_BASE_URL = facebook.origin;
    logger = mockLoggerProvider();
    sut = new GraphInstagramApi(logger);
  });
  afterEach(() => facebook.stop());

  describe("the login", () => {
    it("the login's code becomes a system user's token, whose Pages name the accounts", async () => {
      facebook.answer(200, { access_token: "system-fb" });
      expect(await sut.exchangeLogin("the-code")).toBe("system-fb");
      expect(facebook.received[0]!.query.get("code")).toBe("the-code");
      expect(facebook.received[0]!.query.get("fb_exchange_token")).toBeNull();

      facebook.answer(200, {
        data: [
          {
            name: "Loja",
            instagram_business_account: { id: IG, username: "loja" },
          },
          { name: "Sem Instagram" },
        ],
      });
      facebook.answer(200, { data: [] });
      expect(await sut.listLoginAccounts("system-fb")).toEqual([
        { instagramId: IG, username: "loja", pageName: "Loja" },
      ]);
    });

    it("lists the accounts given to the system user itself, with no Page", async () => {
      facebook.answer(200, {
        data: [{ name: "Loja", instagram_business_account: { id: IG } }],
      });
      facebook.answer(200, {
        data: [
          { id: IG, username: "loja" },
          { id: "17841400000000009", username: "sem.pagina" },
        ],
      });
      expect(await sut.listLoginAccounts("system-fb")).toEqual([
        { instagramId: IG, username: "loja", pageName: "Loja" },
        {
          instagramId: "17841400000000009",
          username: "sem.pagina",
          pageName: null,
        },
      ]);
      expect(facebook.received[1]!.path).toBe(
        "/v27.0/me/assigned_instagram_accounts",
      );
    });

    it("reads the permissions of a login's token, asking as the app", async () => {
      facebook.answer(200, {
        data: { scopes: ["instagram_basic", "pages_show_list"] },
      });
      expect(await sut.loginScopes("system-fb")).toEqual([
        "instagram_basic",
        "pages_show_list",
      ]);
      expect(facebook.received[0]).toMatchObject({
        path: "/v27.0/debug_token",
        authorization: "Bearer 1234567890|the-app-secret",
      });
      expect(facebook.received[0]!.query.get("input_token")).toBe("system-fb");

      facebook.answer(200, { data: {} });
      expect(await sut.loginScopes("system-fb")).toEqual([]);
    });

    it("a token that still works becomes a new one, with its end", async () => {
      facebook.answer(200, { access_token: "next-fb" });
      facebook.answer(200, {
        data: { is_valid: true, app_id: "1234567890", expires_at: 1900000000 },
      });
      expect(await sut.refreshToken("old-fb")).toEqual({
        token: "next-fb",
        expiresAt: new Date(1900000000 * 1000),
      });
      expect(facebook.received[0]!.path).toBe("/v27.0/oauth/access_token");
      expect(facebook.received[0]!.query.get("grant_type")).toBe(
        "fb_exchange_token",
      );
      expect(facebook.received[0]!.query.get("fb_exchange_token")).toBe(
        "old-fb",
      );
      expect(facebook.received[1]!.query.get("input_token")).toBe("next-fb");
    });

    it.each([
      ["cannot be inspected", 400, { error: { code: 100, message: "no" } }],
      ["is of another app", 200, { data: { is_valid: true, app_id: "9" } }],
    ])(
      "a new token that %s is refused, not saved as one that never ends",
      async (_name, status, body) => {
        facebook.answer(200, { access_token: "next-fb" });
        facebook.answer(status, body);
        await expect(sut.refreshToken("old-fb")).rejects.toBeInstanceOf(
          InstagramApiError,
        );
      },
    );
  });

  describe("inspect", () => {
    it("a token of a login lists the account; our app is checked", async () => {
      facebook.answer(200, { data: [{ id: IG, username: "cuidda.demo" }] });
      facebook.answer(200, {
        data: { is_valid: true, app_id: "1234567890", expires_at: 0 },
      });
      expect(await sut.inspect("fb-token", IG)).toEqual({
        username: "cuidda.demo",
        expiresAt: null,
      });
      expect(facebook.received[0]).toMatchObject({
        path: "/v27.0/me/assigned_instagram_accounts",
        authorization: "Bearer fb-token",
      });
      expect(facebook.received[0]!.query.get("appsecret_proof")).toBe(
        createHmac("sha256", "the-app-secret").update("fb-token").digest("hex"),
      );
      expect(facebook.received[1]!.query.get("input_token")).toBe("fb-token");
    });

    it("a token of another app is refused", async () => {
      facebook.answer(200, { data: [{ id: IG, username: "cuidda.demo" }] });
      facebook.answer(200, { data: { is_valid: true, app_id: "999" } });
      await expect(sut.inspect("fb-token", IG)).rejects.toMatchObject({
        reason: "auth_invalid",
      });
    });

    it.each([
      ["its own end", { expires_at: 1900000000 }, 1900000000],
      [
        "the end of its access to data, when the token itself never ends",
        { expires_at: 0, data_access_expires_at: 1800000000 },
        1800000000,
      ],
      [
        "the end of its access to data, when that comes first",
        { expires_at: 1900000000, data_access_expires_at: 1800000000 },
        1800000000,
      ],
      [
        "its own end, when it comes before the one of the data",
        { expires_at: 1700000000, data_access_expires_at: 1800000000 },
        1700000000,
      ],
    ])("the token expires at %s", async (_name, ends, seconds) => {
      facebook.answer(200, { data: [{ id: IG, username: "cuidda.demo" }] });
      facebook.answer(200, {
        data: { is_valid: true, app_id: "1234567890", ...ends },
      });
      expect((await sut.inspect("fb-token", IG)).expiresAt).toEqual(
        new Date(seconds * 1000),
      );
    });

    it("a token with neither end never expires", async () => {
      facebook.answer(200, { data: [{ id: IG, username: "cuidda.demo" }] });
      facebook.answer(200, {
        data: {
          is_valid: true,
          app_id: "1234567890",
          expires_at: 0,
          data_access_expires_at: 0,
        },
      });
      expect((await sut.inspect("fb-token", IG)).expiresAt).toBeNull();
    });

    it("a token that Meta refuses is refused, with no other API to try", async () => {
      facebook.answer(400, { error: { code: 190 } });
      facebook.answer(400, { error: { code: 190 } });
      await expect(sut.inspect("bad-token", IG)).rejects.toMatchObject({
        reason: "auth_invalid",
      });
      expect(facebook.received).toHaveLength(2);
    });

    it("a token that reaches another account is refused", async () => {
      facebook.answer(200, { data: [] });
      facebook.answer(200, { id: "1", username: "outra" });
      await expect(sut.inspect("t", IG)).rejects.toBeInstanceOf(
        InstagramApiError,
      );
    });
  });

  it("sends a text, quoting what it answers", async () => {
    facebook.answer(200, { recipient_id: "998877", message_id: "mid-1" });
    expect(
      await sut.send(ACCESS, "998877", { kind: "text", text: "oi" }, "mid-0"),
    ).toBe("mid-1");
    expect(facebook.received[0]).toMatchObject({
      method: "POST",
      path: `/v27.0/${IG}/messages`,
      body: {
        recipient: { id: "998877" },
        message: { text: "oi" },
        reply_to: { mid: "mid-0" },
      },
    });
  });

  it.each([
    [
      "quick replies",
      {
        kind: "text",
        text: "Qual?",
        quickReplies: [{ title: "Manhã", payload: "am" }],
      },
      {
        text: "Qual?",
        quick_replies: [
          { content_type: "text", title: "Manhã", payload: "am" },
        ],
      },
    ],
    [
      "a video",
      { kind: "file", type: "video", url: "https://x.com/v.mp4" },
      {
        attachment: {
          type: "video",
          payload: { url: "https://x.com/v.mp4" },
        },
      },
    ],
    [
      "an audio",
      { kind: "file", type: "audio", url: "https://x.com/a.m4a" },
      {
        attachment: {
          type: "audio",
          payload: { url: "https://x.com/a.m4a" },
        },
      },
    ],
    [
      "a PDF",
      { kind: "file", type: "file", url: "https://x.com/a.pdf" },
      {
        attachment: { type: "file", payload: { url: "https://x.com/a.pdf" } },
      },
    ],
    [
      "a GIF, as an image",
      { kind: "file", type: "image", url: "https://x.com/a.gif" },
      {
        attachment: {
          type: "image",
          payload: { url: "https://x.com/a.gif" },
        },
      },
    ],
    ["the heart", { kind: "heart" }, { attachment: { type: "like_heart" } }],
    [
      "a button template",
      {
        kind: "links",
        text: "Veja",
        buttons: [{ title: "Abrir", url: "https://x.com/menu" }],
      },
      {
        attachment: {
          type: "template",
          payload: {
            template_type: "button",
            text: "Veja",
            buttons: [
              { type: "web_url", url: "https://x.com/menu", title: "Abrir" },
            ],
          },
        },
      },
    ],
  ] satisfies [string, InstagramSendable, unknown][])(
    "sends %s as Meta's Send API takes it",
    async (_name, message, sent) => {
      facebook.answer(200, { recipient_id: "998877", message_id: "mid-3" });
      expect(await sut.send(ACCESS, "998877", message, null)).toBe("mid-3");
      expect(facebook.received[0]).toMatchObject({
        method: "POST",
        path: `/v27.0/${IG}/messages`,
      });
      expect(facebook.received[0]!.body).toEqual({
        recipient: { id: "998877" },
        message: sent,
      });
    },
  );

  it("reacts with love, and takes it back", async () => {
    facebook.answer(200, { recipient_id: "998877" });
    facebook.answer(200, { recipient_id: "998877" });
    await sut.react(ACCESS, "998877", "mid-9", true);
    await sut.react(ACCESS, "998877", "mid-9", false);
    expect(facebook.received.map(({ path, body }) => [path, body])).toEqual([
      [
        `/v27.0/${IG}/messages`,
        {
          recipient: { id: "998877" },
          sender_action: "react",
          payload: { message_id: "mid-9", reaction: "love" },
        },
      ],
      [
        `/v27.0/${IG}/messages`,
        {
          recipient: { id: "998877" },
          sender_action: "unreact",
          payload: { message_id: "mid-9" },
        },
      ],
    ]);
  });

  it("reads the person's name, username and photo", async () => {
    facebook.answer(200, {
      data: [
        { access_token: "page-token", instagram_business_account: { id: IG } },
      ],
    });
    facebook.answer(200, {
      name: "Ana",
      username: "ana",
      profile_pic: "https://scontent.cdninstagram.com/p.jpg",
    });
    expect(await sut.profile(ACCESS, "998877")).toEqual({
      name: "Ana",
      username: "ana",
      pictureUrl: "https://scontent.cdninstagram.com/p.jpg",
    });
    expect(facebook.received[1]!.path).toBe("/v27.0/998877");
    expect(facebook.received[1]!.query.get("fields")).toBe(
      "name,username,profile_pic",
    );
    facebook.answer(200, {});
    expect(await sut.profile(ACCESS, "998877")).toEqual({
      name: null,
      username: null,
      pictureUrl: null,
    });
  });

  it("reads the person with the token of the account's Page", async () => {
    facebook.answer(200, {
      data: [
        { access_token: "other-page", instagram_business_account: { id: "1" } },
        { access_token: "page-token", instagram_business_account: { id: IG } },
      ],
    });
    facebook.answer(200, { name: "Ana", username: "ana" });
    expect(await sut.profile(ACCESS, "998877")).toMatchObject({
      username: "ana",
    });
    expect(facebook.received[0]!.path).toBe("/v27.0/me/accounts");
    expect(facebook.received[0]!.authorization).toBe("Bearer fb-token");
    expect(facebook.received[1]!.path).toBe("/v27.0/998877");
    expect(facebook.received[1]!.authorization).toBe("Bearer page-token");
    expect(facebook.received[1]!.query.get("appsecret_proof")).toBe(
      createHmac("sha256", "the-app-secret").update("page-token").digest("hex"),
    );

    // The Page's token is kept: the next person costs one request.
    facebook.answer(200, { username: "bia" });
    await sut.profile(ACCESS, "112233");
    expect(facebook.received).toHaveLength(3);
    expect(facebook.received[2]!.authorization).toBe("Bearer page-token");
  });

  it("without a Page of the account, reads the person with the token itself", async () => {
    // A Page's own token cannot list Pages.
    facebook.answer(400, {
      error: { code: 100, message: "nonexisting field" },
    });
    facebook.answer(200, { username: "ana" });
    expect(await sut.profile(ACCESS, "998877")).toMatchObject({
      username: "ana",
    });
    expect(facebook.received[1]!.authorization).toBe("Bearer fb-token");
  });

  it("subscribes the account and its Page, with the Page's token", async () => {
    facebook.answer(200, { success: true });
    facebook.answer(200, {
      data: [
        {
          id: "777",
          access_token: "page-token",
          instagram_business_account: { id: IG },
        },
      ],
    });
    await sut.subscribe(ACCESS, ["messages", "comments"]);
    expect(facebook.received[0]!.method).toBe("POST");
    expect(facebook.received[0]!.path).toBe(`/v27.0/${IG}/subscribed_apps`);
    expect(facebook.received[0]!.query.get("subscribed_fields")).toBe(
      "messages,comments",
    );
    expect(facebook.received[2]!.method).toBe("POST");
    expect(facebook.received[2]!.path).toBe("/v27.0/777/subscribed_apps");
    expect(facebook.received[2]!.authorization).toBe("Bearer page-token");
    // The Page's edge refuses the names that only Instagram has.
    expect(facebook.received[2]!.query.get("subscribed_fields")).toBe(
      "messages,messaging_postbacks,message_reactions",
    );
  });

  it("says that the login may not subscribe the Page", async () => {
    facebook.answer(200, { success: true });
    facebook.answer(200, {
      data: [
        {
          id: "777",
          access_token: "page-token",
          instagram_business_account: { id: IG },
        },
      ],
    });
    facebook.answer(403, {
      error: { code: 200, message: "Requires pages_manage_metadata" },
    });
    await expect(sut.subscribe(ACCESS, ["messages"])).rejects.toBeInstanceOf(
      InstagramPageAccessError,
    );
    // Meta's own words reach the log, and no token does.
    expect(logger.warn).toHaveBeenCalledWith(
      {
        status: 403,
        method: "POST",
        path: "777/subscribed_apps",
        code: 200,
        subcode: null,
        reason: "permission_missing",
        meta: "Requires pages_manage_metadata",
      },
      expect.any(String),
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("page-token");
  });

  it.each([
    ["reaches no Page of the account", { data: [] }],
    [
      "reaches only the Page of another account",
      {
        data: [
          {
            id: "888",
            access_token: "other-page",
            instagram_business_account: { id: "1" },
          },
        ],
      },
    ],
    [
      "reaches a Page with no id",
      {
        data: [
          {
            access_token: "page-token",
            instagram_business_account: { id: IG },
          },
        ],
      },
    ],
  ])("refuses a login that %s: Meta would never call", async (_name, pages) => {
    facebook.answer(200, { success: true });
    facebook.answer(200, pages);
    const refusal = await sut.subscribe(ACCESS, ["messages"]).catch((e) => e);
    expect(refusal).toBeInstanceOf(InstagramPageNotFoundError);
    expect(refusal).toMatchObject({
      statusCode: 400,
      code: "INSTAGRAM_PAGE_NOT_FOUND",
    });
    // No Page's edge is called.
    expect(facebook.received).toHaveLength(2);
  });

  it("ending the subscription of an account with no Page is silent", async () => {
    facebook.answer(200, { success: true });
    facebook.answer(200, { data: [] });
    await expect(sut.unsubscribe(ACCESS)).resolves.toBeUndefined();
    expect(facebook.received).toHaveLength(2);
  });

  it("a busy Meta is not a missing Page: it is raised, and asked again", async () => {
    facebook.answer(200, { success: true });
    facebook.answer(400, { error: { code: 4, message: "limit" } });
    await expect(sut.subscribe(ACCESS, ["messages"])).rejects.toBeInstanceOf(
      InstagramApiError,
    );
    facebook.answer(200, { success: true });
    facebook.answer(200, {
      data: [
        {
          id: "777",
          access_token: "page-token",
          instagram_business_account: { id: IG },
        },
      ],
    });
    await sut.subscribe(ACCESS, ["messages"]);
    expect(facebook.received.at(-1)!.path).toBe("/v27.0/777/subscribed_apps");
  });

  it("ends the subscription of the account and of its Page", async () => {
    facebook.answer(200, { success: true });
    facebook.answer(200, {
      data: [
        {
          id: "777",
          access_token: "page-token",
          instagram_business_account: { id: IG },
        },
      ],
    });
    await sut.unsubscribe(ACCESS);
    expect(facebook.received[0]!.method).toBe("DELETE");
    expect(facebook.received[0]!.path).toBe(`/v27.0/${IG}/subscribed_apps`);
    expect(facebook.received[2]!.method).toBe("DELETE");
    expect(facebook.received[2]!.path).toBe("/v27.0/777/subscribed_apps");
    expect(facebook.received[2]!.authorization).toBe("Bearer page-token");
  });

  it("reads the account's own profile", async () => {
    facebook.answer(200, {
      name: "Loja da Ana",
      username: "lojadaana",
      biography: "Doces",
      profile_picture_url: "https://scontent.cdninstagram.com/me.jpg",
    });
    expect(await sut.ownProfile(ACCESS)).toEqual({
      name: "Loja da Ana",
      username: "lojadaana",
      biography: "Doces",
      pictureUrl: "https://scontent.cdninstagram.com/me.jpg",
    });
    expect(facebook.received[0]!.path).toBe(`/v27.0/${ACCESS.instagramId}`);
    expect(facebook.received[0]!.query.get("fields")).toBe(
      "name,username,biography,profile_picture_url",
    );
    facebook.answer(200, { biography: "" });
    expect(await sut.ownProfile(ACCESS)).toEqual({
      name: null,
      username: null,
      biography: null,
      pictureUrl: null,
    });
  });

  it("asks Meta what an older comment webhook did not say", async () => {
    facebook.answer(200, {
      id: "178",
      text: "Quanto custa?",
      from: { id: "555", username: "ana" },
      media: { id: "900", media_product_type: "REELS" },
      parent_id: "177",
    });
    expect(await sut.comment(ACCESS, "178")).toEqual({
      text: "Quanto custa?",
      username: "ana",
      authorId: "555",
      mediaId: "900",
      productType: "REELS",
      parentId: "177",
    });
    expect(facebook.received[0]!.path).toBe("/v27.0/178");
    expect(facebook.received[0]!.query.get("fields")).toBe(
      "text,username,from{id,username},media{id,media_product_type},parent_id",
    );
  });

  it("a private answer goes to the comment, and says who got it", async () => {
    facebook.answer(200, { recipient_id: "998877", message_id: "mid-2" });
    expect(await sut.privateReply(ACCESS, "178", "oi")).toEqual({
      mid: "mid-2",
      person: "998877",
    });
    expect(facebook.received[0]!.body).toEqual({
      recipient: { comment_id: "178" },
      message: { text: "oi" },
    });
  });

  it("answers and asks about mentions on the right paths", async () => {
    facebook.answer(200, { id: "c-2" });
    facebook.answer(200, { id: "c-3" });
    facebook.answer(200, {
      mentioned_media: {
        caption: "@cuidda",
        username: "joao",
        permalink: "https://i/p",
        timestamp: "2026-12-01T10:00:00+0000",
      },
    });
    expect(await sut.replyToComment(ACCESS, "178", "obrigado")).toBe("c-2");
    expect(await sut.replyToMention(ACCESS, "189", null, "valeu")).toBe("c-3");
    expect(await sut.mention(ACCESS, "189", null)).toMatchObject({
      username: "joao",
      text: "@cuidda",
    });
    expect(
      facebook.received.map(({ method, path }) => `${method} ${path}`),
    ).toEqual([
      "POST /v27.0/178/replies",
      `POST /v27.0/${IG}/mentions`,
      `GET /v27.0/${IG}`,
    ]);
    expect(facebook.received[1]!.query.get("media_id")).toBe("189");
  });

  it("reads a refusal with its subcode", async () => {
    facebook.answer(400, {
      error: { code: 10, error_subcode: 2534022, message: "outside" },
    });
    await expect(
      sut.send(ACCESS, "1", { kind: "text", text: "oi" }, null),
    ).rejects.toMatchObject({
      reason: "reply_window_closed",
      metaDetails: "outside",
    });
  });

  it("an answer that is not Meta's, or a failure of theirs, may have arrived", async () => {
    facebook.answer(502, "<html>bad gateway</html>");
    await expect(
      sut.send(ACCESS, "1", { kind: "text", text: "oi" }, null),
    ).rejects.toMatchObject({
      mayHaveArrived: true,
    });
    facebook.answer(500, { error: { code: 999999 } });
    await expect(
      sut.send(ACCESS, "1", { kind: "text", text: "oi" }, null),
    ).rejects.toBeInstanceOf(InstagramUnreachableError);
  });

  it("nobody listening means it certainly did not leave", async () => {
    await facebook.stop();
    await expect(
      sut.send(ACCESS, "1", { kind: "text", text: "oi" }, null),
    ).rejects.toMatchObject({
      mayHaveArrived: false,
    });
    facebook = new FakeGraph();
    await facebook.start();
  });

  it.each([
    "http://cdn.fbsbx.com/a",
    "https://fbsbx.com.evil.example/a",
    "https://127.0.0.1/a",
    "not a url",
  ])("never fetches a file from %s", async (url) => {
    await expect(sut.download(url)).rejects.toBeInstanceOf(InstagramApiError);
  });

  it("reads where the picture of a post is", async () => {
    facebook.answer(200, {
      media_type: "VIDEO",
      media_url: "https://scontent.cdninstagram.com/v.mp4",
      thumbnail_url: "https://scontent.cdninstagram.com/t.jpg",
    });
    await expect(sut.media(ACCESS, "1790000")).resolves.toEqual({
      mediaType: "VIDEO",
      mediaUrl: "https://scontent.cdninstagram.com/v.mp4",
      thumbnailUrl: "https://scontent.cdninstagram.com/t.jpg",
    });
    expect(facebook.received.at(-1)?.query.get("fields")).toBe(
      "media_type,media_url,thumbnail_url",
    );
  });

  describe("a redirect of Meta's CDN", () => {
    const answer = (status: number, location?: string) =>
      new Response(status === 200 ? "img" : null, {
        status,
        headers: {
          "content-type": "image/jpeg",
          ...(location ? { location } : {}),
        },
      });

    afterEach(() => vi.restoreAllMocks());

    it("is followed to another host of Meta's", async () => {
      const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          answer(302, "https://scontent.cdninstagram.com/p.jpg"),
        )
        .mockResolvedValueOnce(answer(200));
      const file = await sut.download(
        "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1",
      );
      expect(file.mimeType).toBe("image/jpeg");
      expect(String(fetch.mock.calls[1]?.[0])).toBe(
        "https://scontent.cdninstagram.com/p.jpg",
      );
    });

    it("is never followed to any other host", async () => {
      const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(answer(302, "https://evil.example/p.jpg"));
      await expect(
        sut.download("https://lookaside.fbsbx.com/ig_messaging_cdn/?a=1"),
      ).rejects.toBeInstanceOf(InstagramApiError);
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });
});
