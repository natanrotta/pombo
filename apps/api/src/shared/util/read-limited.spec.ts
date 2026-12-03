import { Readable } from "node:stream";
import { readLimited } from "./read-limited";

describe("readLimited", () => {
  it("reads everything up to the limit", async () => {
    const body = Readable.from([Buffer.from("ab"), Buffer.from("cd")]);
    expect((await readLimited(body, 4))?.toString()).toBe("abcd");
  });

  it("gives up past the limit, and stops the stream", async () => {
    const body = Readable.from([Buffer.from("ab"), Buffer.from("cde")]);
    expect(await readLimited(body, 4)).toBeNull();
    expect(body.destroyed).toBe(true);
  });

  it("takes strings as well", async () => {
    expect((await readLimited(Readable.from(["x"]), 1))?.toString()).toBe("x");
  });
});
