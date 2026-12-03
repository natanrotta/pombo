import { beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { makeChat, makeMessage } from "@/test/factories";

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
  defaults: { baseURL: "https://api.test/api" },
}));
vi.mock("@/core/http/httpClient", () => ({ httpClient: http }));

const { HttpConversationRepository } =
  await import("./HttpConversationRepository");

const repository = new HttpConversationRepository();
const unofficial = makeChat({ id: "c1", deviceId: "d1", jid: "ana@lid" });
const official = makeChat({
  id: "c2",
  deviceId: "o1",
  type: "WHATSAPP_OFFICIAL",
  jid: null,
});
const instagram = makeChat({
  id: "c3",
  deviceId: "i1",
  type: "INSTAGRAM",
  jid: null,
  username: "ana",
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe("HttpConversationRepository", () => {
  it("marks as read through the route of the type of the chat", async () => {
    await repository.markRead(unofficial);
    await repository.markRead(official);
    await repository.markRead(instagram);
    expect(http.post.mock.calls).toEqual([
      ["/devices/d1/chats/read", { chatJid: "ana@lid" }],
      ["/official/devices/o1/chats/read", { chatId: "c2" }],
      ["/instagram/devices/i1/chats/read", { chatId: "c3" }],
    ]);
  });

  it("reads the messages of both types by the id of the chat", async () => {
    await repository.listMessages("o1", "c2", "before");
    expect(http.post.mock.lastCall?.slice(0, 2)).toEqual([
      "/devices/o1/chats/messages",
      { chatId: "c2", limit: 20, before: "before" },
    ]);
  });

  it("reads one message as the page around it, of one message", async () => {
    const message = makeMessage({ id: "m1", chatId: "c2" });
    http.post.mockResolvedValueOnce({ messages: [message] });
    await expect(repository.findMessage("o1", "c2", "m1")).resolves.toEqual(
      message,
    );
    expect(http.post.mock.lastCall?.slice(0, 2)).toEqual([
      "/devices/o1/chats/messages",
      { chatId: "c2", around: "m1", limit: 1 },
    ]);
  });

  it("tells a message that is gone apart from a failure", async () => {
    http.post.mockRejectedValueOnce(
      new AppError("Message not found", ErrorCodes.MESSAGE_NOT_FOUND, 404),
    );
    await expect(repository.findMessage("o1", "c2", "m1")).resolves.toBeNull();
    http.post.mockRejectedValueOnce(new AppError("Down", "UNKNOWN_ERROR", 503));
    await expect(repository.findMessage("o1", "c2", "m1")).rejects.toThrow(
      "Down",
    );
  });

  const ALL = {
    tab: "all",
    deviceIds: [],
    channel: null,
    search: "",
    from: null,
    to: null,
  } as const;
  const page = (chats: ReturnType<typeof makeChat>[]) => ({
    chats,
    nextCursor: null,
    serverTime: "2026-01-01T12:00:00.000Z",
  });

  it("lists the inbox with only the filters that narrow it", async () => {
    http.post.mockResolvedValue(page([]));
    await repository.listInbox(ALL, null);
    await repository.listInbox(
      {
        tab: "waiting",
        deviceIds: ["d1", "d2"],
        channel: "INSTAGRAM",
        search: "ana",
        from: "2026-12-01T03:00:00.000Z",
        to: "2026-12-04T02:59:59.999Z",
      },
      "next",
    );
    expect(http.post.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      ["/chats/list", { tab: "all", limit: 50 }],
      [
        "/chats/list",
        {
          tab: "waiting",
          deviceIds: ["d1", "d2"],
          types: ["INSTAGRAM"],
          search: "ana",
          from: "2026-12-01T03:00:00.000Z",
          to: "2026-12-04T02:59:59.999Z",
          cursor: "next",
          limit: 50,
        },
      ],
    ]);
  });

  it("gives the photo as an address the browser can load", async () => {
    http.post.mockResolvedValue(
      page([
        makeChat({ id: "a", avatarUrl: "/media/avatars/a?v=1" }),
        makeChat({ id: "b" }),
      ]),
    );
    const { chats } = await repository.listInbox(ALL, null);
    expect(chats.map(({ avatarUrl }) => avatarUrl)).toEqual([
      "https://api.test/api/media/avatars/a?v=1",
      null,
    ]);
  });

  it("reads chats by id under the list's filter, a hundred at a time", async () => {
    http.post.mockImplementation((_url, body: { chatIds: string[] }) =>
      Promise.resolve(page(body.chatIds.map((id) => makeChat({ id })))),
    );
    const ids = Array.from({ length: 150 }, (_, index) => `c${index}`);
    const chats = await repository.findInboxChats(
      { ...ALL, tab: "unread" },
      ids,
    );
    expect(chats).toHaveLength(150);
    const bodies = http.post.mock.calls.map(
      ([, body]) => body as { tab: string; chatIds: string[]; limit: number },
    );
    expect(
      bodies.map(({ tab, chatIds, limit }) => [tab, chatIds.length, limit]),
    ).toEqual([
      ["unread", 100, 100],
      ["unread", 50, 50],
    ]);
  });

  it("never sends more of a search than the API takes, and takes a larger page when asked", async () => {
    http.post.mockResolvedValue(page([]));
    await repository.listInbox(
      { ...ALL, search: "a".repeat(150) },
      null,
      undefined,
      100,
    );
    expect(http.post.mock.lastCall?.[1]).toEqual({
      tab: "all",
      search: "a".repeat(100),
      limit: 100,
    });
  });

  it("reacts with the key of the choice, and takes it back with none", async () => {
    http.post.mockResolvedValue({ messageId: "q1", status: "PENDING" });
    await expect(repository.react("d1", "m1", "👍", "k1")).resolves.toEqual({
      messageId: "q1",
      status: "PENDING",
    });
    await repository.react("d1", "m1", "", "k2");
    expect(http.post.mock.calls).toEqual([
      [
        "/devices/d1/chats/messages/m1/reactions",
        { emoji: "👍" },
        { headers: { "Idempotency-Key": "k1" } },
      ],
      [
        "/devices/d1/chats/messages/m1/reactions",
        { emoji: "" },
        { headers: { "Idempotency-Key": "k2" } },
      ],
    ]);
  });

  it("deletes for me (204, nothing queued) or for everyone (queued)", async () => {
    http.delete.mockResolvedValueOnce("");
    await expect(
      repository.deleteMessage("d1", "m1", "me", "k1"),
    ).resolves.toBeNull();
    http.delete.mockResolvedValueOnce({ messageId: "q1", status: "PENDING" });
    await expect(
      repository.deleteMessage("d1", "m2", "everyone", "k2"),
    ).resolves.toEqual({ messageId: "q1", status: "PENDING" });
    expect(http.delete.mock.calls).toEqual([
      [
        "/devices/d1/chats/messages/m1",
        { params: { for: "me" }, headers: { "Idempotency-Key": "k1" } },
      ],
      [
        "/devices/d1/chats/messages/m2",
        { params: { for: "everyone" }, headers: { "Idempotency-Key": "k2" } },
      ],
    ]);
  });

  it("starts a chat by number in the body, never in the URL", async () => {
    http.post.mockResolvedValueOnce({
      ...unofficial,
      avatarUrl: "/media/avatars/c1",
    });
    const chat = await repository.startChat("d1", "5511988887777");
    expect(http.post).toHaveBeenCalledWith("/chats", {
      deviceId: "d1",
      phone: "5511988887777",
    });
    expect(chat.avatarUrl).toBe("https://api.test/api/media/avatars/c1");
  });

  it("deletes a chat by its id", async () => {
    http.delete.mockResolvedValueOnce("");
    await expect(repository.deleteChat("c1")).resolves.toBeUndefined();
    expect(http.delete).toHaveBeenCalledWith("/chats/c1");
  });
});
