import { z } from "zod";
import type { ApiAccess } from "@modules/account/domain/entity/api-token.entity";
import type { WhatsAppTool } from "@modules/public-api/application/service/whatsapp-tools.service";
import { mockLoggerProvider } from "@test/mocks";
import { BadRequestError, TooManyRequestsError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { i18n } from "@shared/i18n";
import { createWhatsAppMcpHandler, runTool } from "./mcp-handler";

const access: ApiAccess = {
  tokenId: "t",
  accountId: "a",
  scopes: ["read"],
  deviceIds: [],
  allowedRecipients: [],
  recipientRule: "anyone",
  allowMediaUrls: false,
};

describe("runTool", () => {
  const logger = mockLoggerProvider();
  const run = vi.fn<WhatsAppTool["run"]>();
  const tool: WhatsAppTool = {
    name: "whatsapp_test",
    title: "Test",
    description: "",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    run,
  };
  const { signal } = new AbortController();
  const execute = (scope: "read" | "send" = "read") =>
    runTool({ ...tool, scope }, {}, access, signal, logger);

  // The translations load in the background.
  beforeAll(() =>
    vi.waitFor(() => expect(i18n.hasLoadedNamespace("errors")).toBe(true)),
  );
  beforeEach(() => vi.clearAllMocks());

  it("returns the content", async () => {
    run.mockResolvedValue([{ type: "text", text: "ok" }]);
    expect(await execute()).toEqual({
      content: [{ type: "text", text: "ok" }],
    });
  });

  it("refuses a scope the token lacks, even if the tool was registered", async () => {
    expect((await execute("send")).isError).toBe(true);
    expect(run).not.toHaveBeenCalled();
  });

  it("explains invalid arguments and known errors", async () => {
    run.mockRejectedValueOnce(z.object({ to: z.string() }).safeParse({}).error);
    expect(JSON.stringify(await execute())).toContain("to: ");

    run.mockRejectedValueOnce(
      new TooManyRequestsError("x", undefined, ErrorCodes.FIRST_CONTACT_LIMIT),
    );
    expect(JSON.stringify(await execute())).toContain(
      "FIRST_CONTACT_LIMIT: Daily limit",
    );

    run.mockRejectedValueOnce(
      new BadRequestError("pass deviceId", undefined, ErrorCodes.BAD_REQUEST),
    );
    expect(JSON.stringify(await execute())).toContain("pass deviceId");
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("never shows an unexpected error to the model", async () => {
    run.mockRejectedValue(new Error("SELECT * FROM secret"));
    const result = await execute();
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe("createWhatsAppMcpHandler", () => {
  const handler = createWhatsAppMcpHandler(mockLoggerProvider());

  interface ListedTool {
    name: string;
    annotations?: { readOnlyHint?: boolean };
  }
  const listTools = async (
    authInfo?: ApiAccess,
    modern = false,
  ): Promise<string[]> =>
    (await fetchTools(authInfo, modern)).map((tool) => tool.name);
  const fetchTools = async (
    authInfo?: ApiAccess,
    modern = false,
  ): Promise<ListedTool[]> => {
    const version = modern ? "2026-07-28" : "2025-11-25";
    const response = await handler.fetch(
      new Request("http://pingo.internal/api/mcp", {
        method: "POST",
        headers: {
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          "mcp-protocol-version": version,
          ...(modern ? { "mcp-method": "tools/list" } : {}),
        },
      }),
      {
        parsedBody: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          ...(modern
            ? {
                params: {
                  _meta: {
                    "io.modelcontextprotocol/protocolVersion": version,
                    "io.modelcontextprotocol/clientInfo": {
                      name: "spec",
                      version: "1",
                    },
                    "io.modelcontextprotocol/clientCapabilities": {},
                  },
                },
              }
            : {}),
        },
        ...(authInfo
          ? {
              authInfo: {
                token: "",
                clientId: "t",
                scopes: authInfo.scopes,
                extra: { access: authInfo },
              },
            }
          : {}),
      },
    );
    const body = await response.text();
    const json = body.includes("data: ")
      ? body
          .split("\n")
          .filter((line) => line.startsWith("data: "))
          .at(-1)!
          .slice("data: ".length)
      : body;
    const { result } = JSON.parse(json) as {
      result?: { tools: ListedTool[] };
    };
    return result?.tools ?? [];
  };

  it.each([
    ["2025", false],
    ["2026-07-28", true],
  ])("serves the %s clients", async (_revision, modern) => {
    expect(
      await listTools({ ...access, scopes: ["read", "send"] }, modern),
    ).toHaveLength(13);
  });

  it("offers only what the token can use", async () => {
    expect(await listTools(access)).not.toContain("whatsapp_send");
    expect(await listTools({ ...access, scopes: ["send"] })).toEqual([
      "whatsapp_no_reply_needed",
      "whatsapp_send",
      "whatsapp_mark_read",
      "instagram_reply",
    ]);
  });

  it("offers the contacts tools to a token with that scope, reads as read-only", async () => {
    const tools = await fetchTools({ ...access, scopes: ["contacts"] });
    expect(
      tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint]),
    ).toEqual([
      ["contacts_import", false],
      ["contacts_list", true],
      ["contacts_tag", false],
      ["tags_list", true],
    ]);
    expect(await listTools(access)).not.toContain("contacts_list");
  });

  it("offers nothing without an identity", async () => {
    expect(await listTools()).toEqual([]);
  });
});
