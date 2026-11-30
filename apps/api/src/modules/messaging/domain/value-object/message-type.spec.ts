import {
  MESSAGE_SOURCES,
  MESSAGE_TYPES,
  type MessageSource,
  type MessageType,
} from "@pingo/shared-types";
import { outbox_message_type, outbox_source } from "@generated/prisma/enums";

describe("outbox enums wire contract", () => {
  it("MessageType matches the Prisma outbox_message_type enum", () => {
    expect([...MESSAGE_TYPES].sort()).toEqual(
      Object.values(outbox_message_type).sort(),
    );
    expectTypeOf<MessageType>().toEqualTypeOf<outbox_message_type>();
  });

  it("MessageSource matches the Prisma outbox_source enum", () => {
    expect([...MESSAGE_SOURCES].sort()).toEqual(
      Object.values(outbox_source).sort(),
    );
    expectTypeOf<MessageSource>().toEqualTypeOf<outbox_source>();
  });
});
