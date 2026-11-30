import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { Request, Response } from "express";
import type { McpHttpHandler } from "@modelcontextprotocol/server";
import { requireAccess } from "../middleware/api-token-auth.middleware";

// What the MCP protocol reads. Nothing else is passed on, and above all not the
// Authorization header: the token was already checked.
const FORWARDED_HEADERS = [
  "accept",
  "content-type",
  "mcp-method",
  "mcp-name",
  "mcp-protocol-version",
  "mcp-session-id",
];

/** Connects Express to the MCP handler, which speaks web `Request`/`Response`. */
export class McpController {
  constructor(private readonly handler: McpHttpHandler) {}

  async handle(req: Request, res: Response): Promise<void> {
    const access = requireAccess(req);
    const gone = new AbortController();
    res.on("close", () => gone.abort());

    const headers = new Headers();
    for (const name of FORWARDED_HEADERS) {
      const value = req.header(name);
      if (value !== undefined) headers.set(name, value);
    }
    const response = await this.handler.fetch(
      // The host is fixed on purpose: the Host header is the client's word.
      new globalThis.Request("http://pingo.internal/api/mcp", {
        method: req.method,
        headers,
        signal: gone.signal,
      }),
      {
        parsedBody: req.body,
        authInfo: {
          token: "",
          clientId: access.tokenId,
          scopes: access.scopes,
          extra: { access },
        },
      },
    );

    res.status(response.status);
    response.headers.forEach((value, name) => res.setHeader(name, value));
    if (!response.body) {
      res.end();
      return;
    }
    Readable.fromWeb(response.body as ReadableStream)
      .on("error", () => res.destroy())
      .pipe(res);
  }
}
