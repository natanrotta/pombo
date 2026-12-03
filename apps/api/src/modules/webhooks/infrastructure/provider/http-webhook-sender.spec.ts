import { HttpWebhookSender, webhookDispatcher } from "./http-webhook-sender";
import { signWebhook } from "./hmac-signer";
import { makeWebhookDelivery } from "@modules/webhooks/test/webhook-delivery.factory";
import { mockAppConfig } from "@test/mocks";
import { UnresolvedHostError } from "@shared/util/ssrf-guard";

const { assertSafeOutboundUrl } = vi.hoisted(() => ({
  assertSafeOutboundUrl: vi.fn<(url: string) => Promise<void>>(),
}));
vi.mock("@shared/util/ssrf-guard", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  assertSafeOutboundUrl,
}));

describe("HttpWebhookSender", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const sut = new HttpWebhookSender(mockAppConfig());
  const event = makeWebhookDelivery().event!;
  const send = (
    receiverSecret: string | null = null,
    url = "https://customer.example/hook",
  ) =>
    sut.send({
      url,
      secret: "s",
      receiverSecret,
      event,
    });
  const answer = (status: number): void => {
    fetchMock.mockResolvedValue(new Response(null, { status }));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    assertSafeOutboundUrl.mockResolvedValue(undefined);
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("signs the exact body with the time of this attempt", async () => {
    answer(204);
    expect(await send()).toEqual({ ok: true, statusCode: 204 });

    const [url, init] = fetchMock.mock.calls[0]!;
    const headers = init!.headers as Record<string, string>;
    const timestamp = Number(headers["X-Timestamp"]);
    expect(url).toBe("https://customer.example/hook");
    expect(JSON.parse(init!.body as string)).toEqual(event);
    expect(headers["X-Event-Id"]).toBe(event.eventId);
    expect(headers["X-Signature"]).toBe(
      signWebhook(init!.body as string, timestamp, "s"),
    );
    // Not the event's own time, which can be hours old by now.
    expect(Math.abs(Date.now() / 1000 - timestamp)).toBeLessThan(5);
  });

  it("adds the Standard Webhooks headers only with a receiver's secret", async () => {
    answer(202);
    await send();
    await send(`whsec_${Buffer.alloc(32, 7).toString("base64")}`);

    const [plain, signed] = fetchMock.mock.calls.map(
      ([, init]) => init!.headers as Record<string, string>,
    );
    expect(plain).not.toHaveProperty("webhook-signature");
    expect(signed).toMatchObject({
      "webhook-id": event.eventId,
      "webhook-timestamp": signed!["X-Timestamp"],
      "webhook-signature": expect.stringMatching(/^v1,[\w+/]{43}=$/) as string,
    });
    // What OpenBot accepts as a delivery id.
    expect(event.eventId).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/);
  });

  it("posts once and never follows a redirect", async () => {
    answer(302);
    expect(await send()).toMatchObject({ ok: false, retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![1]!.redirect).toBe("manual");
  });

  it.each([
    [400, false],
    [401, false],
    [404, false],
    [408, true],
    [429, true],
    [500, true],
    [503, true],
  ])("a %i is retryable: %s", async (statusCode, retryable) => {
    answer(statusCode);
    expect(await send()).toEqual({
      ok: false,
      retryable,
      statusCode,
      error: "http_error",
    });
  });

  it("checks the address on every attempt, before any connection", async () => {
    assertSafeOutboundUrl.mockRejectedValue(new Error("private address"));
    expect(await send()).toEqual({
      ok: false,
      retryable: false,
      statusCode: null,
      error: "blocked_url",
    });
    assertSafeOutboundUrl.mockRejectedValue(new UnresolvedHostError("dns"));
    expect(await send()).toMatchObject({ retryable: true });
    expect(fetchMock).not.toHaveBeenCalled();

    assertSafeOutboundUrl.mockResolvedValue(undefined);
    answer(200);
    expect((await send()).ok).toBe(true);
    expect(assertSafeOutboundUrl).toHaveBeenCalledTimes(3);
  });

  it.each([
    "https://customer.example:22/hook",
    "https://customer.example:80/hook",
    "https://customer.example:1023/hook",
    "http://customer.example/hook",
  ])(
    "refuses %s: a service port under 1024, without resolving it",
    async (url) => {
      expect(await send(null, url)).toEqual({
        ok: false,
        retryable: false,
        statusCode: null,
        error: "blocked_url",
      });
      expect(assertSafeOutboundUrl).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    "https://customer.example:443/hook",
    "https://customer.example:8443/hook",
  ])("posts to %s", async (url) => {
    answer(200);
    expect((await send(null, url)).ok).toBe(true);
  });

  it("connects through the agent that checks the address it connects to", async () => {
    answer(200);
    await send();
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({
      dispatcher: webhookDispatcher,
    });
  });

  it("tells a timeout from a network error, and never throws", async () => {
    fetchMock.mockRejectedValue(new DOMException("late", "TimeoutError"));
    expect(await send()).toMatchObject({ error: "timeout", retryable: true });
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await send()).toMatchObject({ error: "network_error" });
  });
});
