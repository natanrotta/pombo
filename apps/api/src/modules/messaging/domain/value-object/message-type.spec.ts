import { MESSAGE_SOURCES, type MessageSource } from "@pingo/shared-types";
import { message_source } from "@generated/prisma/enums";

describe("send enums wire contract", () => {
  it("MessageSource is the Prisma message_source enum but for the phone", () => {
    expect([...MESSAGE_SOURCES, "phone"].sort()).toEqual(
      Object.values(message_source).sort(),
    );
    expectTypeOf<MessageSource>().toEqualTypeOf<
      Exclude<message_source, "phone">
    >();
  });
});
