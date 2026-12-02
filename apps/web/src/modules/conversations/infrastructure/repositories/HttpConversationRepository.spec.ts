import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeChat } from "@/test/factories";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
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

  it("downloads a file through the route of the type of the chat", async () => {
    await repository.downloadMedia(unofficial, "m1");
    await repository.downloadMedia(official, "m1");
    await repository.downloadMedia(instagram, "m1");
    expect(http.get.mock.calls.map(([url]) => url as unknown)).toEqual([
      "/devices/d1/chats/media/m1",
      "/official/devices/o1/media/m1",
      "/instagram/devices/i1/media/m1",
    ]);
  });

  it("reads the messages of both types by the id of the chat", async () => {
    await repository.listMessages("o1", "c2", "before");
    expect(http.post.mock.lastCall?.slice(0, 2)).toEqual([
      "/devices/o1/chats/messages",
      { chatId: "c2", limit: 20, before: "before" },
    ]);
  });
});
