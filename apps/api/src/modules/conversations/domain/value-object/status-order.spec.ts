import { canMoveStatus, statusesBefore } from "./status-order";

describe("the order of a message's status", () => {
  it.each([
    ["SERVER_ACK", "DELIVERY_ACK", true],
    ["DELIVERY_ACK", "READ", true],
    ["SERVER_ACK", "READ", true],
    ["READ", "DELIVERY_ACK", false],
    ["READ", "SERVER_ACK", false],
    ["READ", "READ", false],
    ["PLAYED", "READ", false],
    ["FAILED", "READ", true],
    ["FAILED", "SERVER_ACK", false],
    ["DELIVERY_ACK", "FAILED", false],
    ["SERVER_ACK", "FAILED", true],
  ] as const)("%s → %s: %s", (from, to, expected) => {
    expect(canMoveStatus(from, to)).toBe(expected);
  });

  it("lists what may become read, or delivered", () => {
    expect(statusesBefore("READ")).toEqual([
      "PENDING",
      "SENDING",
      "UNCERTAIN",
      "SERVER_ACK",
      "DELIVERY_ACK",
      "FAILED",
    ]);
    expect(statusesBefore("DELIVERY_ACK")).not.toContain("READ");
  });
});
