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
      expect(queryKeys.devices.detail("dev-1")).toEqual(["devices", "detail", "dev-1"]);
      expect(queryKeys.devices.qr("dev-1")).toEqual(["devices", "qr", "dev-1"]);
      expect(queryKeys.devices.groups("dev-1")).toEqual([
        "devices",
        "groups",
        "dev-1",
      ]);
    });

    it("keeps detail and qr keys distinct for the same device id", () => {
      expect(queryKeys.devices.detail("dev-1")).not.toEqual(queryKeys.devices.qr("dev-1"));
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
    it("keeps each device, search and chat apart", () => {
      expect(queryKeys.conversations.chats("d1", "ana")).not.toEqual(
        queryKeys.conversations.chats("d2", "ana"),
      );
      expect(queryKeys.conversations.messages("d1", "1@lid")).toEqual([
        "conversations",
        "messages",
        "d1",
        "1@lid",
      ]);
    });

    it("refreshes every list together, and never the older messages", () => {
      const { allChats, chats, messages, olderMessages } =
        queryKeys.conversations;
      expect(chats("d1", "ana").slice(0, 2)).toEqual(allChats());
      // A refresh covers every key that starts with the one it is given.
      expect(olderMessages("d1", "1@lid", "p1").slice(0, 4)).not.toEqual(
        messages("d1", "1@lid"),
      );
    });
  });

  it("returns readonly tuples (compile-time guard)", () => {
    // Runtime check: the array must be a real array (the `as const` is a TS-only narrowing).
    const list = queryKeys.devices.list();
    expect(Array.isArray(list)).toBe(true);
  });
});
