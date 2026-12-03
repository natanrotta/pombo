import { ConnectorWhatsAppGateway } from "./connector-whatsapp.gateway";
import { mockAppConfig, mockLoggerProvider } from "@test/mocks";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ConnectorWhatsAppGateway", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const logger = mockLoggerProvider();
  const sut = new ConnectorWhatsAppGateway(mockAppConfig(), logger);

  const answer = (body: unknown, status = 200): void => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("authenticates, escapes the path and never follows a redirect", async () => {
    answer({});
    await sut.connect("../status");

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      "http://connector.test/v1/sessions/..%2Fstatus/connect",
    );
    expect(init).toMatchObject({
      method: "POST",
      redirect: "error",
      headers: { Authorization: "Bearer connector-token" },
    });
  });

  it("tells whether the connector can be used, and never throws", async () => {
    answer({ sessions: 1, connected: 1 });
    expect(await sut.checkHealth()).toBe("up");
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      "http://connector.test/v1/status",
    );
    answer({}, 401);
    expect(await sut.checkHealth()).toBe("unauthorized");
    answer({}, 503);
    expect(await sut.checkHealth()).toBe("down");
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await sut.checkHealth()).toBe("down");
  });

  it("reads each answer", async () => {
    answer({ qr: "code" });
    expect(await sut.getQr("d")).toBe("code");
    answer({ code: "ABCD-1234" });
    expect(await sut.requestPairingCode("d", "5511")).toBe("ABCD-1234");
    answer({ groups: [{ jid: "1@g.us", name: "G" }] });
    expect(await sut.listGroups("d")).toHaveLength(1);
  });

  it("sends the receipts of the messages read in Pingo", async () => {
    answer({ sent: 2 });
    await sut.sendReadReceipts("d", "1@g.us", [
      { waMessageId: "A", senderJid: "9@lid" },
      { waMessageId: "B", senderJid: null },
    ]);
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/sessions\/d\/read$/);
    expect(fetchMock.mock.calls[0]![1]?.body).toBe(
      JSON.stringify({
        chatJid: "1@g.us",
        messages: [
          { id: "A", sender: "9@lid" },
          { id: "B", sender: "" },
        ],
      }),
    );
  });

  it("asks for the history before the oldest stored message", async () => {
    answer({ requested: true, oldestAt: "2026-11-01T10:00:00Z" });
    expect(await sut.requestHistory("d", "9@lid", 50)).toEqual({
      requested: true,
      oldestAt: new Date("2026-11-01T10:00:00Z"),
    });
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(
      /\/sessions\/d\/history$/,
    );
    expect(fetchMock.mock.calls[0]![1]?.body).toBe(
      JSON.stringify({ chatJid: "9@lid", count: 50 }),
    );
    answer({ requested: false });
    expect(await sut.requestHistory("d", "9@lid", 50)).toEqual({
      requested: false,
      oldestAt: null,
    });
  });

  it("resolves a number, or says it is not on WhatsApp", async () => {
    answer({ exists: true, jid: "9@lid", phone: "551188887777" });
    expect(await sut.resolveRecipient("d", "5511988887777")).toEqual({
      jid: "9@lid",
      phone: "551188887777",
    });
    expect(fetchMock.mock.calls[0]![1]?.body).toBe(
      JSON.stringify({ phone: "5511988887777" }),
    );
    answer({ exists: false });
    expect(await sut.resolveRecipient("d", "5511988887777")).toBeNull();
  });

  it("decodes what Go escaped in the media headers", async () => {
    fetchMock.mockResolvedValue(
      new Response("bytes", {
        headers: {
          "x-media-type": "application%2Fpdf",
          "x-media-name": "nota+fiscal+%C3%A1.pdf",
        },
      }),
    );
    expect(await sut.downloadMedia("d", "m")).toEqual({
      data: Buffer.from("bytes"),
      mimeType: "application/pdf",
      fileName: "nota fiscal á.pdf",
    });
  });

  it("asks for a photo by JID, in the body, and reads none as null", async () => {
    fetchMock.mockResolvedValue(
      new Response("jpeg", { headers: { "x-media-type": "image%2Fjpeg" } }),
    );
    expect(await sut.fetchAvatar("d", "ana@lid")).toEqual({
      data: Buffer.from("jpeg"),
      mimeType: "image/jpeg",
      fileName: null,
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://connector.test/v1/sessions/d/avatar");
    expect(init).toMatchObject({
      method: "POST",
      body: JSON.stringify({ jid: "ana@lid" }),
    });

    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await sut.fetchAvatar("d", "bia@lid")).toBeNull();
  });

  it("reads the session's own profile and photo", async () => {
    answer({ jid: "5511@s.whatsapp.net", phone: "5511", name: "Loja" });
    expect(await sut.fetchOwnProfile("d")).toEqual({
      phone: "5511",
      name: "Loja",
      about: null,
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://connector.test/v1/sessions/d/me");
    expect(init).toMatchObject({ method: "GET" });

    fetchMock.mockResolvedValue(
      new Response("png", { headers: { "x-media-type": "image%2Fpng" } }),
    );
    expect(await sut.fetchOwnAvatar("d")).toEqual({
      data: Buffer.from("png"),
      mimeType: "image/png",
      fileName: null,
    });
    expect(String(fetchMock.mock.calls[1]![0])).toBe(
      "http://connector.test/v1/sessions/d/me/avatar",
    );
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await sut.fetchOwnAvatar("d")).toBeNull();

    answer({ error: "not_connected" }, 409);
    await expect(sut.fetchOwnProfile("d")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_OFFLINE,
    });
  });

  it("survives a malformed media header", async () => {
    fetchMock.mockResolvedValue(
      new Response("x", { headers: { "x-media-type": "%E0%A4%A" } }),
    );
    expect(await sut.downloadMedia("d", "m")).toMatchObject({
      mimeType: "application/octet-stream",
      fileName: null,
    });
  });

  it.each([
    ["not_connected", 409, ErrorCodes.DEVICE_OFFLINE, 503],
    ["already_connected", 409, ErrorCodes.DEVICE_ALREADY_CONNECTED, 409],
    ["already_paired", 409, ErrorCodes.DEVICE_ALREADY_PAIRED, 409],
    ["temporarily_banned", 409, ErrorCodes.DEVICE_TEMP_BANNED, 409],
    ["not_found", 404, ErrorCodes.DEVICE_NOT_FOUND, 404],
    ["invalid_phone", 400, ErrorCodes.INVALID_PHONE, 400],
    ["pairing_unavailable", 503, ErrorCodes.PAIRING_UNAVAILABLE, 503],
    ["media_unavailable", 410, ErrorCodes.MEDIA_UNAVAILABLE, 410],
    ["media_too_large", 413, ErrorCodes.MEDIA_TOO_LARGE, 400],
    ["whatsapp_error", 502, ErrorCodes.WHATSAPP_REQUEST_FAILED, 503],
    ["stopping", 503, ErrorCodes.CONNECTOR_UNAVAILABLE, 503],
  ])("maps %s", async (error, status, code, statusCode) => {
    answer({ error }, status);
    await expect(sut.connect("d")).rejects.toMatchObject({ code, statusCode });
  });

  it("explains a token mismatch to the operator, not to the user", async () => {
    answer({ error: "unauthorized" }, 401);
    await expect(sut.connect("d")).rejects.toMatchObject({
      code: ErrorCodes.CONNECTOR_UNAVAILABLE,
    });
    expect(logger.error.mock.calls[0]![1]).toContain("CONNECTOR_TOKEN");
  });

  it("reports a dead connector without logging the request", async () => {
    fetchMock.mockRejectedValue(
      new TypeError("failed: http://connector.test/v1/sessions/d/media/secret"),
    );
    await expect(sut.downloadMedia("d", "secret")).rejects.toMatchObject({
      code: ErrorCodes.CONNECTOR_UNAVAILABLE,
    });
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("secret");
  });

  it("treats an answer that is not JSON as unavailable", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 200 }));
    await expect(sut.listGroups("d")).rejects.toMatchObject({
      code: ErrorCodes.CONNECTOR_UNAVAILABLE,
    });
  });
});
