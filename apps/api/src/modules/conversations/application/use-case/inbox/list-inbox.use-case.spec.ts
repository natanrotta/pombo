import { ListInboxUseCase } from "./list-inbox.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ListInboxUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  const conversations = new InMemoryConversationsRepository();
  const sut = new ListInboxUseCase(devices, conversations);
  const sales = devices.seed({ id: "sales", accountId: "a", name: "Sales" });
  const support = devices.seed({
    id: "support",
    accountId: "a",
    name: "Support",
  });
  const foreign = devices.seed({
    id: "foreign",
    accountId: "b",
    name: "Foreign",
  });

  // The same person talks to all of them: a chat in each.
  for (const { id, accountId } of [sales, support, foreign]) {
    const chatId = `chat-of-${id}`;
    conversations.addChat({
      accountId,
      id: chatId,
      deviceId: id,
      jid: "1@lid",
    });
    conversations.addMessage({
      accountId,
      chatId,
      deviceId: id,
      chatJid: "1@lid",
      content: { text: `to ${id}` },
    });
  }

  const list = async (accountId: string, deviceId?: string) =>
    (
      await sut.execute(accountId, {
        tab: "all",
        deviceIds: deviceId === undefined ? undefined : [deviceId],
        limit: 50,
      })
    ).chats.map((chat) => [chat.deviceId, chat.lastMessage?.content?.text]);

  it("lists every device of the account, and never another account's", async () => {
    const found = await list("a");
    expect(found).toHaveLength(2);
    expect(found).toEqual(
      expect.arrayContaining([
        ["sales", "to sales"],
        ["support", "to support"],
      ]),
    );
    expect(await list("nobody")).toEqual([]);
  });

  it("puts both types of device together", async () => {
    devices.seed({ id: "shop", accountId: "c" });
    devices.seedOfficial({ id: "meta", accountId: "c" });
    for (const deviceId of ["shop", "meta"]) {
      conversations.addChat({
        accountId: "c",
        id: `chat-of-${deviceId}`,
        deviceId,
        jid: deviceId === "meta" ? null : "1@lid",
      });
    }
    expect((await list("c")).map(([deviceId]) => deviceId).sort()).toEqual([
      "meta",
      "shop",
    ]);
    expect((await list("c", "meta")).map(([deviceId]) => deviceId)).toEqual([
      "meta",
    ]);
  });

  it("lists only the device asked for", async () => {
    expect(await list("a", "support")).toEqual([["support", "to support"]]);
  });

  it("never reads another account's device", async () => {
    await expect(list("a", "foreign")).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
  });

  it("goes page by page, without skipping or repeating, with the server's time", async () => {
    devices.seed({ id: "busy", accountId: "p" });
    for (let i = 0; i < 5; i += 1) {
      conversations.addChat({
        accountId: "p",
        deviceId: "busy",
        jid: `${i}@lid`,
        // Two of them at the same moment: the id decides.
        lastMessageAt: new Date(Date.UTC(2026, 0, 1, 0, i < 2 ? 0 : i)),
      });
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await sut.execute("p", { tab: "all", cursor, limit: 2 });
      expect(Date.parse(page.serverTime)).not.toBeNaN();
      seen.push(...page.chats.map((chat) => chat.jid ?? ""));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect(seen.slice(0, 3)).toEqual(["4@lid", "3@lid", "2@lid"]);
  });

  it("filters by tab, channel and search", async () => {
    devices.seed({ id: "tabs", accountId: "t" });
    const chat = (jid: string, extra: object) =>
      conversations.addChat({
        accountId: "t",
        deviceId: "tabs",
        jid,
        ...extra,
      });
    chat("unread@lid", { unreadCount: 2, name: "João Silva" });
    chat("waiting@lid", { waitingSince: new Date(), phone: "5511999" });
    chat("posts@lid", { hasPostMessages: true, type: "INSTAGRAM" });
    chat("1@g.us", {});
    const jids = async (input: object) =>
      (await sut.execute("t", { tab: "all", limit: 50, ...input })).chats.map(
        (found) => found.jid,
      );
    expect(await jids({ tab: "unread" })).toEqual(["unread@lid"]);
    expect(await jids({ tab: "waiting" })).toEqual(["waiting@lid"]);
    expect(await jids({ tab: "groups" })).toEqual(["1@g.us"]);
    expect(await jids({ types: ["INSTAGRAM"] })).toEqual(["posts@lid"]);
    expect(await jids({ search: "joao" })).toEqual(["unread@lid"]);
    expect(await jids({ search: "1199" })).toEqual(["waiting@lid"]);
  });

  it("filters by the date of the last message, with the tabs", async () => {
    devices.seed({ id: "dates", accountId: "d" });
    const at = (jid: string, iso: string, extra: object = {}) =>
      conversations.addChat({
        accountId: "d",
        deviceId: "dates",
        jid,
        lastMessageAt: new Date(iso),
        ...extra,
      });
    at("old@lid", "2026-11-01T12:00:00Z");
    at("start@lid", "2026-12-01T00:00:00Z", { unreadCount: 1 });
    at("mid@lid", "2026-12-02T12:00:00Z");
    at("end@lid", "2026-12-03T00:00:00Z", { unreadCount: 2 });
    at("new@lid", "2026-12-03T00:00:01Z");
    const jids = async (input: object) =>
      (await sut.execute("d", { tab: "all", limit: 50, ...input })).chats.map(
        (found) => found.jid,
      );
    const from = new Date("2026-12-01T00:00:00Z");
    const to = new Date("2026-12-03T00:00:00Z");
    // Both ends are in.
    expect(await jids({ from, to })).toEqual([
      "end@lid",
      "mid@lid",
      "start@lid",
    ]);
    expect(await jids({ from, to, tab: "unread" })).toEqual([
      "end@lid",
      "start@lid",
    ]);
    expect(await jids({ to: from })).toEqual(["start@lid", "old@lid"]);
    expect(await jids({ from: to })).toEqual(["new@lid", "end@lid"]);
  });

  it("reads again only the chats asked for, while they match the filter", async () => {
    devices.seed({ id: "live", accountId: "l" });
    const add = (id: string, unreadCount: number) => {
      conversations.addChat({
        accountId: "l",
        id,
        deviceId: "live",
        jid: `${id}@lid`,
        unreadCount,
      });
      return { id };
    };
    const read = add("read", 0);
    const unread = add("unread", 3);
    add("other", 1);
    const ids = async (tab: "all" | "unread") =>
      (
        await sut.execute("l", {
          tab,
          chatIds: [read.id, unread.id],
          limit: 50,
        })
      ).chats.map((chat) => chat.id);

    expect((await ids("all")).sort()).toEqual([read.id, unread.id].sort());
    // A chat that left the tab is not returned: the dashboard drops it.
    expect(await ids("unread")).toEqual([unread.id]);
    // Another account's chat is never read by its id.
    expect(
      (await sut.execute("a", { tab: "all", chatIds: [read.id], limit: 50 }))
        .chats,
    ).toEqual([]);
  });

  it("refuses a cursor it did not make", async () => {
    await expect(
      sut.execute("a", { tab: "all", cursor: "nope", limit: 5 }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
