import { MESSAGE_STATUSES, type MessageStatus } from "@pingo/shared-types";
import { message_status } from "@generated/prisma/enums";

/** Left in the database enum (dropping an enum value is risky), never written. */
const RETIRED = "HELD";

describe("MessageStatus wire contract", () => {
  it("matches the Prisma message_status enum, but for the retired HELD", () => {
    expect([...MESSAGE_STATUSES].sort()).toEqual(
      Object.values(message_status)
        .filter((status) => status !== RETIRED)
        .sort(),
    );
    expectTypeOf<MessageStatus>().toEqualTypeOf<
      Exclude<message_status, typeof RETIRED>
    >();
  });
});
