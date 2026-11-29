import { Writable } from "node:stream";
import { Request, Response as ExpressResponse } from "express";
import type { McpHttpHandler } from "@modelcontextprotocol/server";
import { McpController } from "./mcp.controller";

const access = {
  tokenId: "t",
  accountId: "a",
  scopes: ["read" as const],
  deviceIds: [],
  allowedRecipients: [],
  allowMediaUrls: false,
};

describe("McpController", () => {
  const handle = vi.fn<McpHttpHandler["fetch"]>();
  const controller = new McpController({
    fetch: handle,
  } as unknown as McpHttpHandler);

  const run = async (overrides: Partial<Request> = {}) => {
    const headers: Record<string, string> = {
      authorization: "Bearer pgo_secret",
      host: "evil.example",
      "content-type": "application/json",
      "mcp-protocol-version": "2026-07-28",
    };
    const req = {
      method: "POST",
      body: { jsonrpc: "2.0" },
      header: (name: string) => headers[name],
      apiAuth: access,
      ...overrides,
    } as unknown as Request;
    let body = "";
    const res = new Writable({
      write(chunk: Buffer, _encoding, done) {
        body += chunk.toString();
        done();
      },
    }) as unknown as ExpressResponse;
    const status = vi.fn();
    const setHeader = vi.fn();
    Object.assign(res, { status, setHeader });
    await controller.handle(req, res);
    await new Promise((resolve) => res.on("finish", resolve));
    return { body, status, setHeader };
  };

  beforeEach(() => vi.clearAllMocks());

  it("passes the identity on, but never the token or the client's host", async () => {
    handle.mockResolvedValue(
      new Response('{"ok":1}', {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const { body, status, setHeader } = await run();

    const [request, options] = handle.mock.calls[0]!;
    expect(request.url).toBe("http://pingo.internal/api/mcp");
    expect(request.headers.get("authorization")).toBeNull();
    expect(request.headers.get("mcp-protocol-version")).toBe("2026-07-28");
    expect(options).toEqual({
      parsedBody: { jsonrpc: "2.0" },
      authInfo: {
        token: "",
        clientId: "t",
        scopes: ["read"],
        extra: { access },
      },
    });
    expect(status).toHaveBeenCalledWith(200);
    expect(setHeader).toHaveBeenCalledWith("content-type", "application/json");
    expect(body).toBe('{"ok":1}');
  });

  it("ends an answer without a body", async () => {
    handle.mockResolvedValue(new Response(null, { status: 202 }));
    const { body, status } = await run();
    expect(status).toHaveBeenCalledWith(202);
    expect(body).toBe("");
  });

  it("fails closed without an authenticated token", async () => {
    await expect(
      controller.handle({} as Request, {} as unknown as ExpressResponse),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(handle).not.toHaveBeenCalled();
  });
});
