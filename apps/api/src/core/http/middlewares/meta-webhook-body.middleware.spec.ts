import http from "node:http";
import net, { type AddressInfo } from "node:net";
import express from "express";
import { container } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { gzipSync } from "node:zlib";
import { readWebhookBody } from "./meta-webhook-body.middleware";

const SIGNATURE = `sha256=${"a".repeat(64)}`;

describe("readWebhookBody", () => {
  let server: http.Server;
  let port: number;
  const handler = vi.fn();
  const onError = vi.fn();

  const start = async (
    options?: Parameters<typeof readWebhookBody>[0],
  ): Promise<void> => {
    const app = express();
    app.post("/", readWebhookBody(options), (req, res) => {
      handler(req.body);
      res.sendStatus(200);
    });
    app.use(((error, _req, res, _next) => {
      onError(error);
      res.sendStatus(500);
    }) as express.ErrorRequestHandler);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    port = (server.address() as AddressInfo).port;
  };
  const post = async (
    body: Buffer | string,
    headers: Record<string, string> = {},
  ): Promise<number> =>
    (
      await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: { "x-hub-signature-256": SIGNATURE, ...headers },
        body: new Uint8Array(Buffer.from(body)),
      })
    ).status;
  /** A caller that never finishes its body. */
  const stall = async (): Promise<net.Socket> => {
    const socket = net.connect(port, "127.0.0.1");
    socket.on("error", () => undefined);
    await new Promise((resolve) => socket.once("connect", resolve));
    socket.write(
      `POST / HTTP/1.1\r\nHost: x\r\nx-hub-signature-256: ${SIGNATURE}\r\nContent-Length: 100\r\n\r\npart`,
    );
    return socket;
  };

  const warn = vi.fn();
  beforeAll(() => {
    container.registerInstance(DI_TOKENS.LoggerProvider, { warn });
  });
  afterAll(() => container.clearInstances());
  beforeEach(() => vi.clearAllMocks());
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it("gives the exact bytes, whatever type they say they are", async () => {
    await start();
    const body = '{ "a":  1,\n"b": "ã" }';
    for (const type of ["application/json", "text/plain", "image/png"]) {
      expect(await post(body, { "content-type": type })).toBe(200);
      expect(handler).toHaveBeenLastCalledWith(Buffer.from(body));
    }
  });

  it("says it once when the signature does not arrive", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 120_000 });
    try {
      await start();
      for (let i = 0; i < 3; i++) {
        expect(await post("{}", { "x-hub-signature-256": "" })).toBe(401);
      }
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    "",
    "sha256=",
    "sha1=abc",
    `${SIGNATURE}a`,
    SIGNATURE.toUpperCase(),
  ])("refuses the signature %j without reading the body", async (signature) => {
    await start();
    expect(await post("{}", { "x-hub-signature-256": signature })).toBe(401);
    expect(handler).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("refuses what is too large or cannot be read, and reports nothing", async () => {
    await start();
    const large = Buffer.alloc(5 * 1024 * 1024);
    expect(await post(large)).toBe(413);
    // A small body that becomes a large one.
    expect(await post(gzipSync(large), { "content-encoding": "gzip" })).toBe(
      413,
    );
    expect(await post("{}", { "content-encoding": "nonsense" })).toBe(415);
    expect(await post("not gzip", { "content-encoding": "gzip" })).toBe(400);
    expect(handler).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("only reads some bodies at once, and recovers when they go away", async () => {
    await start({ maxReading: 2 });
    const callers = [await stall(), await stall()];
    await vi.waitFor(async () => expect(await post("{}")).toBe(503));
    for (const caller of callers) caller.destroy();
    await vi.waitFor(async () => expect(await post("{}")).toBe(200));
  });

  it("one address cannot take every place", async () => {
    await start({ maxReading: 10, maxPerIp: 1 });
    const caller = await stall();
    await vi.waitFor(async () => expect(await post("{}")).toBe(503));
    caller.destroy();
    await vi.waitFor(async () => expect(await post("{}")).toBe(200));
  });

  it("cuts who takes too long, which frees its place", async () => {
    await start({ maxReading: 1, timeoutMs: 100 });
    const caller = await stall();
    await new Promise((resolve) => caller.once("close", resolve));
    expect(await post("{}")).toBe(200);
    expect(onError).not.toHaveBeenCalled();
  });

  it("a body that was read does not count, however long its answer takes", async () => {
    await start({ maxReading: 1 });
    for (let i = 0; i < 5; i++) expect(await post("{}")).toBe(200);
  });
});
