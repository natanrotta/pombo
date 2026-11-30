import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";

const PREFIX = "v1.";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

const aad = (context: string): Buffer => Buffer.from(`pingo:${context}`);

/**
 * AES-256-GCM: `v1.` + base64(nonce ‖ ciphertext ‖ tag). The messages were once
 * sealed like this too, and `connector convert-content` still opens them (in Go,
 * `internal/crypt`): `testdata/vector.json` pins the two together.
 */
export class AesGcmContentCipher implements IContentCipher {
  private readonly key: Buffer;
  private readonly hashKey: Buffer;

  constructor(keyBase64: string) {
    this.key = Buffer.from(keyBase64, "base64");
    // A separate key for the HMAC: one key must never serve two algorithms.
    this.hashKey = createHmac("sha256", this.key)
      .update("pingo:fingerprint")
      .digest();
  }

  seal(context: string, plaintext: string): string {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    cipher.setAAD(aad(context));
    const sealed = Buffer.concat([
      nonce,
      cipher.update(plaintext, "utf8"),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    return PREFIX + sealed.toString("base64");
  }

  open(context: string, value: string): string | null {
    if (!value.startsWith(PREFIX)) return null;
    const sealed = Buffer.from(value.slice(PREFIX.length), "base64");
    if (sealed.length < NONCE_BYTES + TAG_BYTES) return null;
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        this.key,
        sealed.subarray(0, NONCE_BYTES),
        { authTagLength: TAG_BYTES },
      );
      decipher.setAAD(aad(context));
      decipher.setAuthTag(sealed.subarray(-TAG_BYTES));
      return Buffer.concat([
        decipher.update(sealed.subarray(NONCE_BYTES, -TAG_BYTES)),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      return null;
    }
  }

  fingerprint(value: string): string {
    return createHmac("sha256", this.hashKey).update(value).digest("hex");
  }
}
