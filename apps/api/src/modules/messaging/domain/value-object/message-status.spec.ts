import { MESSAGE_STATUSES, type MessageStatus } from "@pingo/shared-types";
import { message_status } from "@generated/prisma/enums";

describe("MessageStatus wire contract", () => {
  it("matches the Prisma message_status enum", () => {
    expect([...MESSAGE_STATUSES].sort()).toEqual(
      Object.values(message_status).sort(),
    );
    expectTypeOf<MessageStatus>().toEqualTypeOf<message_status>();
  });
});
