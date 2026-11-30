import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { hasReadLatest } from "./last-read";

describe("hasReadLatest", () => {
  const add = (type: "text" | "reaction" = "text") =>
    new InMemoryConversationsRepository().addMessage({
      deviceId: "d",
      chatJid: null,
      type,
    });
  const read = add();

  it("is true for the newest one, or when only reactions came after it", () => {
    expect(hasReadLatest([read, add()], read.id)).toBe(true);
    expect(hasReadLatest([add("reaction"), read], read.id)).toBe(true);
  });

  it("is false when there is a newer one, or it is not there", () => {
    expect(hasReadLatest([add(), read], read.id)).toBe(false);
    expect(hasReadLatest([add()], read.id)).toBe(false);
    expect(hasReadLatest([], read.id)).toBe(false);
  });
});
