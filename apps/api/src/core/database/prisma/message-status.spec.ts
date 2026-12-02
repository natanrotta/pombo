import { MESSAGE_STATUSES } from "@pingo/shared-types";
import { toMessageStatus } from "./message-status";

describe("toMessageStatus", () => {
  it("keeps every status of the wire contract", () => {
    for (const status of MESSAGE_STATUSES) {
      expect(toMessageStatus(status)).toBe(status);
    }
  });

  it("refuses the retired HELD", () => {
    expect(() => toMessageStatus("HELD")).toThrow(
      expect.objectContaining({ statusCode: 500 }),
    );
  });
});
