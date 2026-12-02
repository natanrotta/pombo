import { makeChatMessage } from "@modules/conversations/test/chat.factory";
import { hasReadLatest } from "./last-read";

describe("hasReadLatest", () => {
  const read = makeChatMessage();

  it("is true when the message read is the newest one", () => {
    expect(hasReadLatest(read, read.id)).toBe(true);
  });

  it("is false when there is a newer one, or no message at all", () => {
    expect(hasReadLatest(makeChatMessage(), read.id)).toBe(false);
    expect(hasReadLatest(undefined, read.id)).toBe(false);
  });
});
