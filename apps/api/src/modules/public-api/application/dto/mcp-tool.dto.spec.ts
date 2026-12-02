import {
  GetUpdatesArgsSchema,
  InstagramInteractionsArgsSchema,
  InstagramReplyArgsSchema,
  ListChatsArgsSchema,
  SendArgsSchema,
} from "./mcp-tool.dto";

const key = { idempotencyKey: "12345678" };
const id = "3f1c2f0e-0000-4000-8000-000000000001";

describe("MCP tool arguments", () => {
  it("a text is the default, to a chat or to a phone in any mask", () => {
    expect(
      SendArgsSchema.parse({ to: "99@lid", text: "oi", ...key }),
    ).toMatchObject({ type: "text", to: "99@lid" });
    expect(
      SendArgsSchema.parse({ to: "+55 (11) 99999-0000", text: "oi", ...key })
        .to,
    ).toBe("5511999990000");
  });

  it("a chat's id is never taken as a phone", () => {
    const chatId = "12345678-0000-4000-8000-000000000001";
    expect(SendArgsSchema.parse({ to: chatId, text: "oi", ...key }).to).toBe(
      chatId,
    );
    for (const to of [id.slice(0, -1), `x${id}`, "5511999990000a"]) {
      expect(SendArgsSchema.safeParse({ to, text: "oi", ...key }).success).toBe(
        false,
      );
    }
  });

  it.each<[object, string]>([
    [{ to: "99@lid" }, "text"],
    [{ to: "99@lid", type: "image" }, "mediaId"],
    [
      { to: "99@lid", type: "image", mediaId: id, mediaUrl: "https://e.com/a" },
      "mediaId",
    ],
    [{ to: "99@lid", type: "reaction", emoji: "👍" }, "reactToMessageId"],
    [{ to: "99@lid", type: "reaction", reactToMessageId: id }, "emoji"],
  ])("%j needs %s", (args, field) => {
    const { error } = SendArgsSchema.safeParse({ ...args, ...key });
    expect(error?.issues.map((issue) => issue.path[0])).toContain(field);
  });

  it("an empty emoji removes a reaction", () => {
    expect(
      SendArgsSchema.safeParse({
        to: "99@lid",
        type: "reaction",
        emoji: "",
        reactToMessageId: id,
        ...key,
      }).success,
    ).toBe(true);
  });

  it("the heart needs nothing, and up to 13 buttons pass: each channel has its own limit", () => {
    expect(
      SendArgsSchema.safeParse({ to: id, type: "heart", ...key }).success,
    ).toBe(true);
    const buttons = (count: number) =>
      SendArgsSchema.safeParse({
        to: id,
        type: "buttons",
        text: "Qual?",
        buttons: Array.from({ length: count }, (_, index) => ({
          id: `b${index}`,
          title: `Opção ${index}`,
        })),
        ...key,
      }).success;
    expect(buttons(13)).toBe(true);
    expect(buttons(14)).toBe(false);
  });

  it.each([
    { to: "x@broadcast", text: "oi" },
    { to: "Ana", text: "oi" },
    { to: "99@lid", text: "x".repeat(4097) },
    { to: "99@lid", type: "image", mediaUrl: "file:///etc/passwd" },
    { to: "99@lid", type: "image", mediaId: "not-an-upload" },
    { to: "99@lid", text: "oi", idempotencyKey: "short" },
    { to: "99@lid", text: "oi", source: "dashboard" },
  ])("refuses %j", (args) => {
    expect(SendArgsSchema.safeParse({ ...key, ...args }).success).toBe(false);
  });

  it("reads have defaults and refuse what they do not know", () => {
    expect(ListChatsArgsSchema.parse({})).toEqual({ limit: 50 });
    expect(GetUpdatesArgsSchema.parse({ cursor: 3 })).toMatchObject({
      cursor: 3,
      waitSeconds: 0,
    });
    expect(ListChatsArgsSchema.safeParse({ accountId: "b" }).success).toBe(
      false,
    );
  });
});

describe("Instagram tool arguments", () => {
  const interactionId = "3f1c2f0e-0000-4000-8000-000000000002";

  it("an answer has the limits of its kind", () => {
    const parse = (kind: string, text: string) =>
      InstagramReplyArgsSchema.safeParse({
        interactionId,
        kind,
        text,
        idempotencyKey: "12345678",
      }).success;
    expect(parse("PUBLIC", "x".repeat(2200))).toBe(true);
    expect(parse("PRIVATE", "x".repeat(1001))).toBe(false);
    expect(parse("PRIVATE", " ")).toBe(false);
    expect(parse("OTHER", "oi")).toBe(false);
  });

  it("the list takes the device from the token, not from the body", () => {
    expect(InstagramInteractionsArgsSchema.parse({})).toEqual({ limit: 50 });
    expect(
      InstagramInteractionsArgsSchema.safeParse({ accountId: "x" }).success,
    ).toBe(false);
  });
});
