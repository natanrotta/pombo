import { describe, expect, it } from "vitest";
import { queryKeys } from "./queryKeys";

describe("queryKeys", () => {
  describe("hierarchy", () => {
    it("nests narrow keys under the entity's `all` root", () => {
      expect(queryKeys.messaging.messageStatus("msg-1")[0]).toBe("messaging");
      expect(queryKeys.devices.list()[0]).toBe("devices");
      expect(queryKeys.account.apiTokens()[0]).toBe("account");
    });
  });

  describe("devices namespace", () => {
    it("nests list/detail/qr/groups under the devices root, encoding the id", () => {
      expect(queryKeys.devices.all).toEqual(["devices"]);
      expect(queryKeys.devices.list()).toEqual(["devices", "list"]);
      expect(queryKeys.devices.detail("dev-1")).toEqual([
        "devices",
        "detail",
        "dev-1",
      ]);
      expect(queryKeys.devices.qr("dev-1")).toEqual(["devices", "qr", "dev-1"]);
      expect(queryKeys.devices.groups("dev-1")).toEqual([
        "devices",
        "groups",
        "dev-1",
      ]);
    });

    it("keeps detail and qr keys distinct for the same device id", () => {
      expect(queryKeys.devices.detail("dev-1")).not.toEqual(
        queryKeys.devices.qr("dev-1"),
      );
    });
  });

  describe("instagram namespace", () => {
    it("nests every read of interactions under one key", () => {
      expect(queryKeys.instagram.interactions("d1", ["a", "b"])).toEqual([
        "instagram",
        "interactions",
        "d1",
        "a",
        "b",
      ]);
      expect(queryKeys.instagram.interactions("d1", []).slice(0, 2)).toEqual(
        queryKeys.instagram.allInteractions(),
      );
      expect(queryKeys.instagram.preview("d1", "post", "p1")).toEqual([
        "instagram",
        "preview",
        "d1",
        "post",
        "p1",
      ]);
    });
  });

  describe("account namespace", () => {
    it("exposes apiTokens() under the account root", () => {
      expect(queryKeys.account.all).toEqual(["account"]);
      expect(queryKeys.account.apiTokens()).toEqual(["account", "api-tokens"]);
    });
  });

  describe("messaging namespace", () => {
    it("nests messageStatus under the messaging root, encoding the id", () => {
      expect(queryKeys.messaging.all).toEqual(["messaging"]);
      expect(queryKeys.messaging.messageStatus("msg-1")).toEqual([
        "messaging",
        "message-status",
        "msg-1",
      ]);
    });
  });

  describe("conversations namespace", () => {
    const filter = {
      tab: "all",
      channel: null,
      deviceIds: ["d1"],
      search: "ana",
    };

    it("keeps each tab, channel, device, search and chat apart", () => {
      const { inbox } = queryKeys.conversations;
      for (const other of [
        { ...filter, tab: "unread" },
        { ...filter, channel: "INSTAGRAM" },
        { ...filter, deviceIds: ["d2"] },
        { ...filter, deviceIds: [] },
        { ...filter, search: "" },
      ]) {
        expect(inbox(other)).not.toEqual(inbox(filter));
      }
      expect(queryKeys.conversations.messages("chat-1")).toEqual([
        "conversations",
        "messages",
        "chat-1",
      ]);
    });

    it("refreshes every list together, and never the older messages", () => {
      const { allChats, chat, inbox, messages, olderMessages } =
        queryKeys.conversations;
      expect(inbox(filter).slice(0, 2)).toEqual(allChats());
      expect(chat("chat-1").slice(0, 2)).toEqual(allChats());
      // A refresh covers every key that starts with the one it is given.
      expect(olderMessages("chat-1", "p1").slice(0, 3)).not.toEqual(
        messages("chat-1"),
      );
    });
  });

  it("returns readonly tuples (compile-time guard)", () => {
    // Runtime check: the array must be a real array (the `as const` is a TS-only narrowing).
    const list = queryKeys.devices.list();
    expect(Array.isArray(list)).toBe(true);
  });
});
