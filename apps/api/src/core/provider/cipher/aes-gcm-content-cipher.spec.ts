import { readFileSync } from "node:fs";
import path from "node:path";
import { AesGcmContentCipher } from "./aes-gcm-content-cipher";

interface Vector {
  key: string;
  deviceId: string;
  plaintext: string;
  sealed: string;
}

// The same file the Go implementation is tested against.
const vector = JSON.parse(
  readFileSync(
    path.resolve(
      __dirname,
      "../../../../../connector/internal/crypt/testdata/vector.json",
    ),
    "utf8",
  ),
) as Vector;

describe("AesGcmContentCipher", () => {
  const sut = new AesGcmContentCipher(vector.key);

  it("opens the vector shared with the connector", () => {
    expect(sut.open(vector.deviceId, vector.sealed)).toBe(vector.plaintext);
  });

  it("round-trips, with a different ciphertext each time", () => {
    const first = sut.seal("device-a", "olá 🐧");
    const second = sut.seal("device-a", "olá 🐧");
    expect(first).not.toBe(second);
    expect(sut.open("device-a", first)).toBe("olá 🐧");
    expect(sut.open("device-a", sut.seal("device-a", ""))).toBe("");
  });

  it("does not open for another context or another key", () => {
    const sealed = sut.seal("device-a", "secret");
    expect(sut.open("device-b", sealed)).toBeNull();
    const other = new AesGcmContentCipher(
      Buffer.alloc(32, 1).toString("base64"),
    );
    expect(other.open("device-a", sealed)).toBeNull();
  });

  it.each(["", "plain text", "v1.", "v1.AAAA", "v2.AAAA"])(
    "returns null for the malformed value %j",
    (value) => {
      expect(sut.open("device-a", value)).toBeNull();
    },
  );

  it("detects a changed byte", () => {
    const bytes = Buffer.from(sut.seal("d", "secret").slice(3), "base64");
    bytes[20]! ^= 1;
    expect(sut.open("d", `v1.${bytes.toString("base64")}`)).toBeNull();
  });

  it("fingerprints are stable, keyed and do not contain the value", () => {
    const other = new AesGcmContentCipher(
      Buffer.alloc(32, 1).toString("base64"),
    );
    expect(sut.fingerprint("a")).toBe(sut.fingerprint("a"));
    expect(sut.fingerprint("a")).not.toBe(sut.fingerprint("b"));
    expect(sut.fingerprint("a")).not.toBe(other.fingerprint("a"));
    // Stored as `request_hash`: another value would turn a retry into a conflict.
    expect(other.fingerprint("hello")).toBe(
      "5843319f2335371d8733a138048543757b9dde554162e215b6ccee16390b9f66",
    );
  });
});
